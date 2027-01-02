import "./environment.js";
import { randomUUID as uuid } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import request from "supertest";
import { campus, database as db, post, supplyFixture } from "@soko/db";
import { createApi } from "../support/api.js";
import { buyerApi } from "../support/buyers.js";

const scope = { cooperativeId: campus };
const pickups = "/api/v1/pickups";
const schedule = async (buyer) =>
  (
    await buyer.http
      .get(pickups)
      .expect("Cache-Control", /no-store/)
      .expect(200)
  ).body;
const where = (id) => ({ ...scope, id });
const key = (id) => ({ cooperativeId_id: where(id) });
const worker = () =>
  promisify(execFile)(process.execPath, ["scripts/jobs.js", "integration", "once"]);

test(
  "case D from paid supply to deposit and collection without other transactions",
  () => scenario(true),
  60000,
);
test(
  "checkout retries, deadlines, refunds, stock disputes and competing collection",
  () => scenario(false),
  60000,
);

async function scenario(cleanRun) {
  const clock = Math.floor(Date.now() / 1000);
  const { app, signed, path, loginAs } = await buyerApi(clock);
  const listingId = uuid(),
    slotId = uuid(),
    batchId = uuid(),
    deliveryId = uuid();
  let original;
  let supply;
  const orders = "/api/v1/orders";
  const fund = () => db.fund.findUniqueOrThrow({ where: scope });
  const batch = () => db.batch.findUniqueOrThrow({ where: key(batchId) });
  const slot = () => db.pickupSlot.findUniqueOrThrow({ where: key(slotId) });
  const cmd = (orderId, action) => ({ orderId, action, key: uuid() });
  const events = (orderId) => db.paymentEvent.findMany({ where: { ...scope, orderId } });
  const close = async (orderId) => {
    const past = new Date(clock * 1000);
    await db.customerOrder.update({
      where: key(orderId),
      data: { createdAt: new Date(+past - 1000), expiresAt: past },
    });
    await db.outboxJob.updateMany({ where: { ...scope, source: orderId }, data: { dueAt: past } });
  };
  try {
    const staff = await signed("STAFF"),
      finance = await signed("TREASURER"),
      buyer = await signed("BUYER"),
      other = await signed("BUYER");
    await request(app.getHttpServer()).get(orders).expect(401);
    await staff.http.get(orders).expect(403);
    await request(app.getHttpServer()).get(pickups).expect(401);
    await staff.http.get(pickups).expect(403);
    await buyer.http.get(pickups + "?buyer=" + other.id).expect(400);
    supply = await supplyFixture(campus, finance.username, "tests");
    original = await fund();
    expect(original.cash.toFixed(2)).toBe("5000.00");
    const quote = await db.farmerQuote.findFirstOrThrow({
      where: { ...scope, series: "supply-001" },
    });
    const goods = await db.$transaction((tx) =>
      post(tx, {
        ...scope,
        actorId: staff.id,
        source: deliveryId,
        key: uuid(),
        command: "receive",
        kind: "receive",
        amount: "10000.00",
      }),
    );
    await db.delivery.create({
      data: {
        ...where(deliveryId),
        journalId: goods.id,
        staffId: staff.id,
        lineId: supply,
        accepted: 40,
        reference: uuid(),
      },
    });
    await db.batch.create({
      data: { ...where(batchId), deliveryId, quantity: 40, onHand: 40, totalCost: "10000.00" },
    });
    await db.$transaction([
      db.purchaseLine.update({ where: key(supply), data: { received: { increment: 40 } } }),
      db.stockMovement.create({
        data: {
          ...scope,
          batchId,
          actorId: staff.id,
          kind: "RECEIVE",
          quantity: 40,
          cost: "10000.00",
          source: deliveryId,
        },
      }),
    ]);
    await db.listing.create({
      data: {
        ...where(listingId),
        productId: quote.productId,
        pricedById: finance.id,
        price: "350.00",
        published: true,
      },
    });
    const startsAt = new Date(Math.ceil(Date.now() / 60000) * 60000 + 3600000);
    await db.pickupSlot.create({
      data: {
        ...where(slotId),
        staffId: staff.id,
        startsAt,
        endsAt: new Date(+startsAt + 3600000),
        capacity: 1,
      },
    });
    const basket = async () => (await buyer.http.get(path).expect(200)).body;
    const hold = async () => {
      const view = await basket();
      const s = view.slots.items.find((s) => s.id === slotId);
      const res = await buyer
        .save({
          action: "reserve",
          slotId,
          key: uuid(),
          review: view.review,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })
        .expect(200);
      return res.body.orderId;
    };
    await buyer.save({ key: uuid(), action: "set", listingId, quantity: 30 }).expect(200);
    if (cleanRun) {
      const id = await hold();
      await buyer.command(cmd(id, "pay")).expect(200);
      const deposit = await fund();
      expect(deposit.cash.toFixed(2)).toBe("15500.00");
      expect(deposit.deposits.toFixed(2)).toBe("10500.00");
      expect(await batch()).toMatchObject({ onHand: 40, reserved: 30 });
      expect(await db.journal.count({ where: { ...scope, kind: { in: ["sale", "cost"] } } })).toBe(
        0,
      );
      await db.pickupSlot.update({
        where: key(slotId),
        data: { startsAt: new Date(clock * 1000) },
      });
      for (const step of ["pack", "ready", "arrive"])
        await staff.shop("queue", cmd(id, step)).expect(200);
      const { body } = await buyer.http.get("/api/v1/receipt?reveal=1&orderId=" + id).expect(200);
      await staff.shop("queue", { ...cmd(id, "collect"), code: body.code }).expect(200);
      const posted = await db.journal.findMany({ where: { ...scope, source: id } });
      const sale = posted.find((j) => j.kind === "sale");
      const cost = posted.find((j) => j.kind === "cost");
      expect(sale).toMatchObject({ debit: "deposits", credit: "sales" });
      expect(cost).toMatchObject({ debit: "costOfGoodsSold", credit: "inventory" });
      expect(sale.amount.minus(cost.amount).toFixed(2)).toBe("3000.00");
      const final = await fund();
      expect(
        [final.cash, final.deposits, final.inventory, final.advances].map((v) => v.toFixed(2)),
      ).toEqual(["15500.00", "0.00", "2500.00", "0.00"]);
      expect(await batch()).toMatchObject({ onHand: 10, reserved: 0 });
      const movements = await db.stockMovement.findMany({
        where: { ...scope, batchId, kind: "CONSUME" },
      });
      expect(movements).toHaveLength(1);
      expect(movements[0].quantity).toBe(30);
      expect(movements[0].cost.toFixed(2)).toBe("7500.00");
      return;
    }
    async function recount(observed) {
      const version = (await batch()).countVersion;
      await staff
        .shop("counts", {
          key: uuid(),
          action: "count",
          batchId,
          version,
          expected: 40,
          observed,
          spoiled: 0,
          reason: "Internal recount evidence",
        })
        .expect(200);
    }
    const cancelled = await hold();
    await recount(39);
    expect((await basket()).hold.pickupPaused).toBe(true);
    await buyer.command(cmd(cancelled, "cancel")).expect(200);
    expect(await events(cancelled)).toHaveLength(0);
    expect((await batch()).reserved).toBe(0);
    expect((await slot()).committed).toBe(0);
    await recount(40);
    const failed = await hold();
    const fail = cmd(failed, "fail");
    await buyer.command(fail).expect(200, { orderId: failed, state: "FAILED" });
    await buyer.command(fail).expect(200);
    expect(await events(failed)).toHaveLength(1);
    expect((await batch()).reserved).toBe(0);
    expect((await slot()).committed).toBe(0);
    expect((await basket()).items[0].quantity).toBe(30);
    const late = await hold();
    await recount(39);
    await close(late);
    await buyer.command(cmd(late, "pay")).expect(200, { orderId: late, state: "EXPIRED" });
    expect(await events(late)).toHaveLength(0);
    const boundary = await db.customerOrder.findUniqueOrThrow({ where: key(late) });
    expect(boundary.closedAt).toEqual(boundary.expiresAt);
    expect((await batch()).reserved).toBe(0);
    await recount(40);
    const race = await hold();
    await close(race);
    const [attempt] = await Promise.all([buyer.command(cmd(race, "pay")), worker()]);
    expect(attempt.body.state === "EXPIRED" || attempt.body.code === "HOLD_EXPIRED").toBe(true);
    expect(await events(race)).toHaveLength(0);
    expect((await slot()).committed).toBe(0);
    const orderId = await hold();
    const pay = cmd(orderId, "pay"),
      cancel = cmd(orderId, "cancel");
    const summary = "/api/v1/receipt?orderId=" + orderId;
    const receipt = summary + "&reveal=1";
    await other.command(pay).expect(404);
    await staff.command(pay).expect(403);
    await buyer.http.post(orders).send(pay).expect(403);
    await buyer.command({ ...pay, total: "1.00" }).expect(400);
    await buyer.command({ ...pay, state: "PAID" }).expect(400);
    expect(await schedule(buyer)).toEqual({ items: [], more: false });
    const before = await basket();
    expect(before.hold.pickupPaused).toBe(false);
    await recount(39);
    const pausedBasket = await basket();
    expect(pausedBasket.hold).toMatchObject({
      orderId,
      pickupPaused: true,
      expiresAt: before.hold.expiresAt,
    });
    expect(JSON.stringify(pausedBasket)).not.toContain("Internal recount evidence");
    await other.command(pay).expect(404);
    await buyer
      .command(pay)
      .expect(409)
      .expect((r) => expect(r.body.code).toBe("STOCK_BLOCKED"));
    expect(await events(orderId)).toHaveLength(0);
    expect(await db.receipt.count({ where: { ...scope, orderId } })).toBe(0);
    expect(await db.journal.count({ where: { ...scope, source: orderId } })).toBe(0);
    expect(
      await db.outboxJob.count({ where: { ...scope, source: orderId, operation: "pickup-open" } }),
    ).toBe(0);
    expect((await fund()).deposits.toFixed(2)).toBe("0.00");
    expect((await slot()).committed).toBe(1);
    expect(await batch()).toMatchObject({ reserved: 30, onHand: 40 });
    await recount(40);
    expect((await basket()).hold).toMatchObject({
      orderId,
      pickupPaused: false,
      expiresAt: before.hold.expiresAt,
    });
    // An inconsistent reservation counter also fails closed.
    await db.batch.update({ where: key(batchId), data: { reserved: 29 } });
    await buyer
      .command(pay)
      .expect(409)
      .expect((r) => expect(r.body.code).toBe("REVIEW_REQUIRED"));
    await db.batch.update({ where: key(batchId), data: { reserved: 30 } });
    const paid = { orderId, state: "PAID" };
    await Promise.all([buyer.command(pay).expect(200, paid), buyer.command(pay).expect(200, paid)]);
    await buyer.command({ ...pay, key: uuid() }).expect(409);
    await buyer.command({ ...pay, action: "cancel" }).expect(409);
    expect((await basket()).items).toHaveLength(0);
    expect(await events(orderId)).toHaveLength(1);
    expect(await db.receipt.count({ where: { ...scope, orderId } })).toBe(1);
    // Exact response protects against copying financial or collection fields.
    expect(await schedule(other)).toEqual({ items: [], more: false });
    expect(await schedule(buyer)).toEqual({
      items: [
        {
          startsAt: startsAt.toISOString().replace(".000Z", "Z"),
          endsAt: new Date(+startsAt + 3600000).toISOString().replace(".000Z", "Z"),
          state: "PAID",
          arrived: false,
          waitMinutes: null,
          windowEnded: false,
        },
      ],
      more: false,
    });
    const hidden = await buyer.http
      .get(summary)
      .expect("Cache-Control", /no-store/)
      .expect(200);
    expect(hidden.body.code === null).toBe(true);
    expect(hidden.body.codeAvailable).toBe(true);
    expect(hidden.body.pickupPaused).toBe(false);
    for (const extra of [
      "&reveal=0",
      "&reveal=true",
      "&reveal=1&reveal=1",
      "&orderId=" + orderId,
    ]) {
      await buyer.http.get(summary + extra).expect(400);
    }
    await other.http.get(summary).expect(404);
    await other.http.get(receipt).expect(404);
    await staff.http.get(receipt).expect(403);
    await other.command(cancel).expect(404);
    expect((await other.http.get(orders)).body.items).toHaveLength(0);
    const { body: privateReceipt } = await buyer.http
      .get(receipt)
      .expect("Cache-Control", /no-store/)
      .expect(200);
    expect(/^\d{10}$/.test(privateReceipt.code)).toBe(true);
    expect(hidden.text.includes(privateReceipt.code)).toBe(false);
    expect(privateReceipt.total).toBe("10500.00");
    const history = (await buyer.http.get(orders).expect(200)).body;
    expect(history.items.find((item) => item.orderId === orderId).state).toBe("PAID");
    expect(JSON.stringify(history).includes(privateReceipt.code)).toBe(false);
    const saved = await db.commandResult.findMany({ where: { ...scope, actorId: buyer.id } });
    expect(JSON.stringify(saved).includes(privateReceipt.code)).toBe(false);
    const notice = await db.outboxJob.findFirstOrThrow({
      where: { ...scope, operation: "pickup-open", source: orderId },
    });
    expect(notice.dueAt).toEqual(startsAt);
    expect(history.items.find((i) => i.orderId === orderId).pickupOpen).toBe(false);
    await db.pickupSlot.update({ where: key(slotId), data: { startsAt: new Date(clock * 1000) } });
    await db.outboxJob.update({ where: key(notice.id), data: { dueAt: new Date(clock * 1000) } });
    await worker();
    expect(
      (await buyer.http.get(orders)).body.items.find((i) => i.orderId === orderId).pickupOpen,
    ).toBe(true);
    const second = await createApi();
    try {
      const fresh = await loginAs(buyer.username, second.app);
      const read = await fresh.http.get(receipt).expect(200);
      expect(read.body.code === privateReceipt.code).toBe(true);
    } finally {
      await second.app.close();
    }
    const balance = await fund();
    expect(balance.cash.toFixed(2)).toBe("15500.00");
    expect(balance.deposits.toFixed(2)).toBe("10500.00");
    expect(balance.cash.minus(balance.deposits).toFixed(2)).toBe("5000.00");
    await expect(
      db.$transaction((tx) =>
        post(tx, {
          ...scope,
          actorId: finance.id,
          source: uuid(),
          key: uuid(),
          command: "expense",
          kind: "expense",
          amount: "5001.00",
        }),
      ),
    ).rejects.toThrow("INSUFFICIENT_FUNDS");
    expect(await db.journal.count({ where: { ...scope, kind: { in: ["sale", "cost"] } } })).toBe(0);
    expect(await batch()).toMatchObject({ onHand: 40, reserved: 30 });
    expect(
      (await buyer.http.get("/api/v1/market")).body.find((i) => i.id === listingId).available,
    ).toBe(10);
    // Roll back even the refund if a later stock release fails.
    await db.batch.update({ where: key(batchId), data: { reserved: 0 } });
    await buyer.command(cancel).expect(503);
    expect((await fund()).deposits.toFixed(2)).toBe("10500.00");
    expect(await events(orderId)).toHaveLength(1);
    expect((await buyer.http.get(receipt)).body.code === privateReceipt.code).toBe(true);
    await db.batch.update({ where: key(batchId), data: { reserved: 30 } });
    await Promise.all([buyer.command(cancel).expect(200), buyer.command(cancel).expect(200)]);
    await buyer.command({ ...cancel, key: uuid() }).expect(409);
    await buyer.command(pay).expect(200, paid);
    const refunded = (await buyer.http.get(receipt).expect(200)).body;
    expect(refunded.code === null).toBe(true);
    expect(refunded.codeAvailable).toBe(false);
    expect((await schedule(buyer)).items).toEqual([]);
    expect(
      (await buyer.http.get(orders)).body.items.find((i) => i.orderId === orderId).pickupOpen,
    ).toBe(false);
    expect(refunded.refund).toBe("10500.00");
    const journal = await db.journal.findMany({ where: { ...scope, source: orderId } });
    expect(journal).toHaveLength(2);
    expect(journal.find((j) => j.kind === "refund").reversalOf).toBe(
      journal.find((j) => j.kind === "deposit").id,
    );
    expect(await events(orderId)).toHaveLength(2);
    expect(
      await db.stockMovement.count({
        where: { ...scope, batchId, kind: "RELEASE", allocation: { line: { orderId } } },
      }),
    ).toBe(1);
    expect((await fund()).cash.toFixed(2)).toBe("5000.00");
    expect((await fund()).deposits.toFixed(2)).toBe("0.00");
    expect(await batch()).toMatchObject({ reserved: 0, onHand: 40 });
    expect((await slot()).committed).toBe(0);
    await exerciseQueue({
      staff,
      buyer,
      other,
      finance,
      slotId,
      batchId,
      listingId,
      clock,
      hold,
      cmd,
      batch,
      fund,
      slot,
      startsAt,
      events,
    });
  } finally {
    await app.close();
    // Only this test's disposable records. Reverse any net fixture delta on an interrupted assertion.
    await db.$transaction(async (tx) => {
      const ids = (await tx.customerOrder.findMany({ where: { ...scope, slotId } })).map(
        (row) => row.id,
      );
      const selected = { ...scope, orderId: { in: ids } };
      const sources = { ...scope, source: { in: ids } };
      if (original)
        await tx.fund.update({
          where: scope,
          data: {
            cash: original.cash,
            advances: original.advances,
            inventory: original.inventory,
            deposits: original.deposits,
          },
        });
      await tx.handover.deleteMany({ where: selected });
      await tx.journal.deleteMany({ where: { ...sources, kind: { in: ["sale", "cost"] } } });
      const losses = await tx.stockLoss.findMany({ where: { ...scope, count: { batchId } } });
      if (await tx.stockMovement.count({ where: { ...scope, batchId, kind: "RECEIVE" } }))
        await tx.purchaseLine.update({ where: key(supply), data: { received: { decrement: 40 } } });
      await tx.stockMovement.deleteMany({ where: { ...scope, batchId } });
      for (const loss of losses) {
        await tx.stockLoss.delete({ where: key(loss.id) });
        await tx.journal.deleteMany({ where: { ...scope, id: loss.journalId } });
      }
      await tx.stockCount.deleteMany({ where: { ...scope, batchId } });
      await tx.receipt.deleteMany({ where: selected });
      await tx.paymentEvent.deleteMany({ where: selected });
      await tx.journal.deleteMany({ where: { ...sources, kind: "refund" } });
      await tx.journal.deleteMany({ where: { ...sources, kind: "deposit" } });
      await tx.outboxJob.deleteMany({ where: sources });
      await tx.allocation.deleteMany({ where: { ...scope, batchId } });
      await tx.orderLine.deleteMany({ where: selected });
      await tx.customerOrder.deleteMany({ where: { ...scope, slotId } });
      await tx.basketItem.deleteMany({ where: { ...scope, listingId } });
      await tx.pickupSlot.deleteMany({ where: where(slotId) });
      await tx.listing.deleteMany({ where: where(listingId) });
      await tx.batch.deleteMany({ where: where(batchId) });
      await tx.delivery.deleteMany({ where: where(deliveryId) });
      await tx.journal.deleteMany({ where: { ...scope, source: deliveryId, kind: "receive" } });
    });
    await db.$disconnect();
  }
}

async function exerciseQueue({
  staff,
  buyer,
  other,
  finance,
  slotId,
  batchId,
  listingId,
  clock,
  hold,
  cmd,
  batch,
  fund,
  slot,
  startsAt,
  events,
}) {
  const path = "/api/v1/shop/queue";
  const queue = (filter = "") => staff.http.get(path + filter).expect(200);
  const save = (input) => staff.shop("queue", input);
  const action = (id, name) => save(cmd(id, name));
  const time = (start, end) =>
    db.pickupSlot.update({
      where: key(slotId),
      data: { startsAt: new Date(start), endsAt: new Date(end) },
    });
  const now = clock * 1000;
  async function pay(quantity) {
    await time(+startsAt, +startsAt + 3600000);
    await buyer.save({ key: uuid(), action: "set", listingId, quantity }).expect(200);
    const id = await hold();
    await buyer.command(cmd(id, "pay")).expect(200);
    const { body } = await buyer.http.get("/api/v1/receipt?reveal=1&orderId=" + id).expect(200);
    return { ...cmd(id, "collect"), code: body.code };
  }
  async function ready(id) {
    await action(id, "pack").expect(200);
    await action(id, "ready").expect(200);
  }
  async function released(id) {
    expect((await events(id)).filter((e) => e.kind === "REFUND")).toHaveLength(1);
    expect(
      await db.stockMovement.count({
        where: { ...scope, batchId, kind: "RELEASE", allocation: { line: { orderId: id } } },
      }),
    ).toBe(1);
    expect(
      (await buyer.http.get("/api/v1/receipt?reveal=1&orderId=" + id)).body.code === null,
    ).toBe(true);
    expect((await fund()).deposits.toFixed(2)).toBe("0.00");
  }
  await buyer.http.get(path).expect(403);
  await finance.http.get(path).expect(403);
  const waiting = "?status=WAITING";
  await buyer.http.get(path + waiting).expect(403);
  await finance.http.get(path + waiting).expect(403);
  await checkWaitingPages({ staff, buyer, other, slotId, listingId, now, queue });
  const missed = (await pay(1)).orderId;
  await buyer.shop("queue", cmd(missed, "pack")).expect(403);
  await action(missed, "missed").expect(409);
  await time(now - 60000, now);
  expect((await schedule(buyer)).items).toEqual([]);
  const overdue = await queue("?status=MISSED");
  expect(overdue.body.items.some((i) => i.orderId === missed)).toBe(true);
  expect((await batch()).reserved).toBe(1);
  const refund = cmd(missed, "missed");
  await save(refund).expect(200);
  await save(refund).expect(200);
  await action(missed, "missed").expect(409);
  await released(missed);

  const collect = await pay(30);
  const id = collect.orderId;
  const status = async () =>
    (await buyer.http.get("/api/v1/orders")).body.items.find((o) => o.orderId === id).state;
  const page = await queue("?search=" + id.slice(0, 8));
  expect(page.body.items[0]).toMatchObject({ orderId: id, state: "PAID" });
  expect(page.text.includes(collect.code) || page.text.includes(buyer.id)).toBe(false);
  await action(id, "ready").expect(409);
  await action(id, "pack").expect(200);
  expect(await status()).toBe("PACKING");
  expect((await schedule(buyer)).items[0].state).toBe("PACKING");
  await action(id, "ready").expect(200);
  expect(await status()).toBe("READY");
  await save(collect).expect(409);
  const waitingForOrder = () => queue(waiting + "&search=" + id);
  expect((await waitingForOrder()).body.items).toEqual([]);
  await action(id, "arrive").expect(200);
  await action(id, "arrive").expect(409);
  const arrived = await waitingForOrder();
  expect(arrived.body.items).toMatchObject([{ orderId: id, state: "READY", started: false }]);
  expect(arrived.text.includes(collect.code) || arrived.text.includes(buyer.id)).toBe(false);
  expect((await schedule(buyer)).items[0]).toMatchObject({
    state: "READY",
    arrived: true,
    waitMinutes: 0,
    windowEnded: false,
  });
  await save(collect).expect(409);
  await time(now, now + 60000);
  const wrong = collect.code === "0000000000" ? "1111111111" : "0000000000";
  await save({ ...collect, code: wrong })
    .expect(409)
    .expect((r) => expect(r.body.code).toBe("INVALID_CODE"));
  await db.fund.update({ where: scope, data: { inventory: "0.00" } });
  await save(collect).expect(409);
  expect(await batch()).toMatchObject({ reserved: 30, onHand: 40 });
  expect((await fund()).deposits.toFixed(2)).toBe("10500.00");
  await db.fund.update({ where: scope, data: { inventory: "10000.00" } });
  // At the exact closing boundary an arrived buyer is still waiting. Never
  // return a precise arrival timestamp, order reference, staff ID or code.
  await time(now - 600000, now);
  await db.customerOrder.update({ where: key(id), data: { arrivedAt: new Date(now - 179999) } });
  expect(await schedule(buyer)).toEqual({
    items: [
      {
        startsAt: new Date(now - 600000).toISOString().replace(".000Z", "Z"),
        endsAt: new Date(now).toISOString().replace(".000Z", "Z"),
        state: "READY",
        arrived: true,
        waitMinutes: 2,
        windowEnded: true,
      },
    ],
    more: false,
  });
  expect(await schedule(other)).toEqual({ items: [], more: false });
  await action(id, "missed").expect(409);
  await db.customerOrder.update({ where: key(id), data: { arrivedAt: new Date(now - 37000) } });
  await Promise.all([save(collect).expect(200), save(collect).expect(200)]);
  await save({ ...collect, key: uuid() }).expect(409);
  await save({ ...collect, code: wrong }).expect(409);
  await buyer.command(cmd(id, "cancel")).expect(409);
  expect(await status()).toBe("COLLECTED");
  expect((await waitingForOrder()).body.items).toEqual([]);
  expect((await schedule(buyer)).items).toEqual([]);
  expect((await buyer.http.get("/api/v1/receipt?reveal=1&orderId=" + id)).body.code === null).toBe(
    true,
  );
  expect((await queue("?status=COLLECTED&search=" + id)).body.items[0].waitSeconds).toBe(37);
  expect((await slot()).committed).toBe(1);
  expect(await batch()).toMatchObject({ reserved: 0, onHand: 10 });
  expect(await db.handover.count({ where: { ...scope, orderId: id } })).toBe(1);
  const entries = await db.journal.findMany({ where: { ...scope, source: id } });
  expect(entries).toHaveLength(3);
  expect(entries.find((j) => j.kind === "sale").amount.toFixed(2)).toBe("10500.00");
  expect(entries.find((j) => j.kind === "cost").amount.toFixed(2)).toBe("7500.00");
  const balances = await fund();
  expect([balances.cash, balances.deposits, balances.inventory].map((x) => x.toFixed(2))).toEqual([
    "15500.00",
    "0.00",
    "2500.00",
  ]);
  await db.pickupSlot.update({ where: key(slotId), data: { capacity: 3 } });
  const damage = await pay(1);
  await ready(damage.orderId);
  await action(damage.orderId, "arrive").expect(200);
  await time(now, now + 60000);
  const version = (await batch()).countVersion;
  const {
    body: { countId },
  } = await staff
    .shop("counts", {
      action: "count",
      batchId,
      version,
      expected: 10,
      observed: 10,
      spoiled: 1,
      reason: "One reserved box spoiled",
      key: uuid(),
    })
    .expect(200);
  const approve = { action: "approve", batchId, version: version + 1, countId, key: uuid() };
  await finance.shop("counts", approve).expect(409);
  expect((await queue("?status=BLOCKED")).body.items.some((i) => i.countId === countId)).toBe(true);
  const history = (await buyer.http.get("/api/v1/orders").expect(200)).body;
  expect((await schedule(buyer)).items[0]).toMatchObject({
    state: "PAUSED",
    arrived: true,
    waitMinutes: 0,
    windowEnded: false,
  });
  const paused = history.items.find((row) => row.orderId === damage.orderId);
  expect(paused).toMatchObject({ pickupPaused: true, pickupOpen: false, state: "READY" });
  for (const suffix of ["", "&reveal=1"]) {
    const read = await buyer.http
      .get("/api/v1/receipt?orderId=" + damage.orderId + suffix)
      .expect(200);
    expect(read.body.pickupPaused).toBe(true);
    expect(read.body.codeAvailable).toBe(false);
    expect(read.body.code === null).toBe(true);
    expect(read.text.includes(damage.code) || read.text.includes(countId)).toBe(false);
  }
  await save(damage)
    .expect(409)
    .expect((r) => expect(r.body.code).toBe("STOCK_BLOCKED"));
  // The blocked attempt counted once. Four more attempts exhaust this order's window.
  const invalid = damage.code === "0000000000" ? "1111111111" : "0000000000";
  for (let attempt = 0; attempt < 4; attempt++)
    await save({ ...damage, code: invalid, key: uuid() }).expect(409);
  await save(damage).expect(429);
  const release = { ...cmd(damage.orderId, "damage"), countId };
  await save({ ...release, countId: uuid() }).expect(409);
  await save(release).expect(200);
  await save(release).expect(200);
  await released(damage.orderId);
  expect(await schedule(buyer)).toEqual({ items: [], more: false });
  expect(await batch()).toMatchObject({ reserved: 0, onHand: 10, blocked: true });
  await finance.shop("counts", approve).expect(200);
  expect(await batch()).toMatchObject({ reserved: 0, onHand: 9, blocked: false });
  expect((await fund()).inventory.toFixed(2)).toBe("2250.00");
  const race = await pay(1);
  await ready(race.orderId);
  await action(race.orderId, "arrive").expect(200);
  await time(now - 60000, now);
  const results = await Promise.all([save(race), buyer.command(cmd(race.orderId, "cancel"))]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await schedule(buyer)).toEqual({ items: [], more: false });
  const collected = results[0].status === 200;
  expect(await db.handover.count({ where: { ...scope, orderId: race.orderId } })).toBe(
    Number(collected),
  );
  expect((await batch()).onHand).toBe(collected ? 8 : 9);
  expect((await batch()).reserved).toBe(0);
  expect((await fund()).deposits.toFixed(2)).toBe("0.00");
  if (!collected) await released(race.orderId);
}

// Disposable read fixture only. The checkout journey exercises real payment,
// arrival and collection separately without mixing these rows into the ledger.
async function checkWaitingPages({ staff, buyer, other, slotId, listingId, now, queue }) {
  const prefix = uuid().slice(0, 8);
  const rows = Array.from({ length: 22 }, (_, i) => ({
    ...where(prefix + uuid().slice(8)),
    slotId,
    buyerId: i % 2 ? buyer.id : other.id,
    state: ["PAID", "PACKING", "READY"][i % 3],
    total: "350.00",
    createdAt: new Date(now - 120000),
    expiresAt: new Date(now + 600000),
    arrivalStaffId: staff.id,
    arrivedAt: new Date(now - 60000 + Math.min(i, 19) * 1000),
  }));
  const ids = rows.map((r) => r.id);
  const selected = { ...scope, id: { in: ids } };
  const query = "?status=WAITING&search=" + prefix;
  try {
    await db.customerOrder.createMany({ data: rows });
    await db.orderLine.createMany({
      data: ids.map((orderId) => ({
        ...where(uuid()),
        orderId,
        listingId,
        quantity: 1,
        unitPrice: "350.00",
      })),
    });
    const page = await queue(query);
    expect(page.headers["cache-control"]).toMatch(/no-store/);
    const ordered = [...ids.slice(0, 19), ...ids.slice(19).sort()];
    expect(page.body.items.map((r) => r.orderId)).toEqual(ordered.slice(0, 20));
    expect(page.body.next).toBe(ordered[19]);
    for (const person of [buyer, other, staff]) {
      expect(page.text).not.toContain(person.id);
      expect(page.text).not.toContain(person.username);
    }
    await db.customerOrder.update({
      where: key(page.body.next),
      data: { state: "CANCELLED", closedAt: new Date(now) },
    });
    const next = await queue(query + "&cursor=" + page.body.next);
    expect(next.body.items.map((r) => r.orderId)).toEqual(ordered.slice(20));
    expect(next.body.next).toBeNull();
    expect((await queue("?status=WAITING&search=" + page.body.next)).body.items).toEqual([]);

    // Exercise the planner cap with 21 open orders. A future booking without
    // a check-in must not displace a waiting order, even at the same slot.
    const open = ordered.filter((id) => id !== page.body.next);
    await db.customerOrder.updateMany({
      where: { ...scope, id: { in: open } },
      data: { buyerId: buyer.id },
    });
    await db.customerOrder.update({
      where: key(open[0]),
      data: { arrivedAt: null, arrivalStaffId: null },
    });
    const capped = await schedule(buyer);
    expect(capped.more).toBe(true);
    expect(capped.items).toHaveLength(20);
    expect(capped.items.every((item) => item.arrived)).toBe(true);
    expect(capped.items.map((item) => item.state)).toEqual(
      open.slice(1).map((id) => rows.find((row) => row.id === id).state),
    );
    expect(await schedule(other)).toEqual({ items: [], more: false });
  } finally {
    await db.orderLine.deleteMany({ where: { ...scope, orderId: { in: ids } } });
    await db.customerOrder.deleteMany({ where: selected });
  }
}
