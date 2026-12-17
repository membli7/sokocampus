import "./environment.js";
import { randomUUID as uuid } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import request from "supertest";
import { campus, database as db, post, supplyFixture } from "@soko/db";
import { createApi } from "../support/api.js";
import { buyerApi } from "../support/buyers.js";

const scope = { cooperativeId: campus };
const where = (id) => ({ ...scope, id });
const key = (id) => ({ cooperativeId_id: where(id) });
const worker = () =>
  promisify(execFile)(process.execPath, ["scripts/jobs.js", "integration", "once"]);

test("case D deposit, private receipt, retries, deadline, failure and atomic refund", async () => {
  const clock = Math.floor(Date.now() / 1000);
  const { app, signed, path, loginAs } = await buyerApi(clock);
  const listingId = uuid(),
    slotId = uuid(),
    batchId = uuid(),
    deliveryId = uuid();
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
    const supply = await supplyFixture(campus, finance.username, "tests");
    expect((await fund()).cash.toFixed(2)).toBe("5000.00");
    const quote = await db.farmerQuote.findFirstOrThrow({
      where: { ...scope, series: "supply-001" },
    });
    await db.delivery.create({
      data: {
        ...where(deliveryId),
        staffId: staff.id,
        lineId: supply,
        accepted: 40,
        reference: uuid(),
      },
    });
    await db.batch.create({
      data: { ...where(batchId), deliveryId, quantity: 40, onHand: 40, totalCost: "10000.00" },
    });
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
    const cancelled = await hold();
    await buyer.command(cmd(cancelled, "cancel")).expect(200);
    expect(await events(cancelled)).toHaveLength(0);
    const failed = await hold();
    const fail = cmd(failed, "fail");
    await buyer.command(fail).expect(200, { orderId: failed, state: "FAILED" });
    await buyer.command(fail).expect(200);
    expect(await events(failed)).toHaveLength(1);
    expect((await batch()).reserved).toBe(0);
    expect((await slot()).committed).toBe(0);
    expect((await basket()).items[0].quantity).toBe(30);
    const late = await hold();
    await close(late);
    await buyer.command(cmd(late, "pay")).expect(200, { orderId: late, state: "EXPIRED" });
    expect(await events(late)).toHaveLength(0);
    const boundary = await db.customerOrder.findUniqueOrThrow({ where: key(late) });
    expect(boundary.closedAt).toEqual(boundary.expiresAt);
    const race = await hold();
    await close(race);
    const [attempt] = await Promise.all([buyer.command(cmd(race, "pay")), worker()]);
    expect(attempt.body.state === "EXPIRED" || attempt.body.code === "HOLD_EXPIRED").toBe(true);
    expect(await events(race)).toHaveLength(0);
    expect((await slot()).committed).toBe(0);
    const orderId = await hold();
    const pay = cmd(orderId, "pay"),
      cancel = cmd(orderId, "cancel");
    const receipt = "/api/v1/receipt?orderId=" + orderId;
    await other.command(pay).expect(404);
    await staff.command(pay).expect(403);
    await buyer.http.post(orders).send(pay).expect(403);
    await buyer.command({ ...pay, total: "1.00" }).expect(400);
    await buyer.command({ ...pay, state: "PAID" }).expect(400);
    const paid = { orderId, state: "PAID" };
    await Promise.all([buyer.command(pay).expect(200, paid), buyer.command(pay).expect(200, paid)]);
    await buyer.command({ ...pay, key: uuid() }).expect(409);
    await buyer.command({ ...pay, action: "cancel" }).expect(409);
    expect((await basket()).items).toHaveLength(0);
    expect(await events(orderId)).toHaveLength(1);
    expect(await db.receipt.count({ where: { ...scope, orderId } })).toBe(1);
    await other.http.get(receipt).expect(404);
    await staff.http.get(receipt).expect(403);
    await other.command(cancel).expect(404);
    expect((await other.http.get(orders)).body.items).toHaveLength(0);
    const { body: privateReceipt } = await buyer.http
      .get(receipt)
      .expect("Cache-Control", /no-store/)
      .expect(200);
    expect(/^\d{10}$/.test(privateReceipt.code)).toBe(true);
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
  } finally {
    await app.close();
    // Only this test's disposable records. Reverse any net fixture delta on an interrupted assertion.
    await db.$transaction(async (tx) => {
      const ids = (await tx.customerOrder.findMany({ where: { ...scope, slotId } })).map(
        (row) => row.id,
      );
      const selected = { ...scope, orderId: { in: ids } };
      const sources = { ...scope, source: { in: ids } };
      const entries = await tx.journal.findMany({ where: sources });
      if (entries.length === 1)
        for (const j of entries) {
          const delta = j.kind === "deposit" ? j.amount : j.amount.negated();
          await tx.fund.update({
            where: scope,
            data: { cash: { decrement: delta }, deposits: { decrement: delta } },
          });
        }
      await tx.receipt.deleteMany({ where: selected });
      await tx.paymentEvent.deleteMany({ where: selected });
      await tx.journal.deleteMany({ where: { ...sources, kind: "refund" } });
      await tx.journal.deleteMany({ where: { ...sources, kind: "deposit" } });
      await tx.outboxJob.deleteMany({ where: sources });
      await tx.stockMovement.deleteMany({ where: { ...scope, batchId } });
      await tx.allocation.deleteMany({ where: { ...scope, batchId } });
      await tx.orderLine.deleteMany({ where: selected });
      await tx.customerOrder.deleteMany({ where: { ...scope, slotId } });
      await tx.basketItem.deleteMany({ where: { ...scope, listingId } });
      await tx.pickupSlot.deleteMany({ where: where(slotId) });
      await tx.listing.deleteMany({ where: where(listingId) });
      await tx.batch.deleteMany({ where: where(batchId) });
      await tx.delivery.deleteMany({ where: where(deliveryId) });
    });
    await db.$disconnect();
  }
});
