import "./environment.js";
import { reconcile } from "../support/reconcile.js";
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

test(
  "case D from paid supply to deposit and collection without other transactions",
  () => scenario("caseD"),
  60000,
);
test(
  "checkout retries, deadlines, refunds, stock disputes and competing collection",
  () => scenario("exceptions"),
  60000,
);

test(
  "staff queue sorts windows and pages tied paid orders without duplication",
  () => scenario("queue"),
  120000,
);
test(
  "Nairobi midnight and two batches at a different price match the CSV",
  () => scenario("midnight"),
  60000,
);
async function scenario(mode) {
  const split = mode === "midnight";
  const midnight = new Date(Date.now() + 86400000);
  midnight.setUTCHours(21, 0, 0, 0);
  const clock = Math.floor((split ? +midnight : Date.now()) / 1000);
  const { app, signed, path, loginAs } = await buyerApi(clock);
  const listingId = uuid(),
    slotId = uuid(),
    earlierId = uuid(),
    batchId = uuid(),
    deliveryId = uuid(),
    secondBatch = uuid(),
    secondDelivery = uuid();
  const expenseRef = uuid();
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
    supply = await supplyFixture(campus, finance.username, "tests");
    original = await fund();
    expect(original.cash.toFixed(2)).toBe("5000.00");
    if (mode === "caseD")
      expect((await reconcile()).expected).toMatchObject({
        cash: "5000.00",
        capital: "15000.00",
        advances: "10000.00",
        sales: "0.00",
        inventory: "0.00",
      });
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
        amount: split ? "500.00" : "10000.00",
      }),
    );
    await db.delivery.create({
      data: {
        ...where(deliveryId),
        journalId: goods.id,
        staffId: staff.id,
        lineId: supply,
        accepted: split ? 2 : 40,
        reference: uuid(),
      },
    });
    await db.batch.create({
      data: {
        ...where(batchId),
        deliveryId,
        quantity: split ? 2 : 40,
        onHand: split ? 2 : 40,
        totalCost: split ? "500.00" : "10000.00",
        createdAt: new Date(Date.now() - 10000),
      },
    });
    await db.$transaction([
      db.purchaseLine.update({ where: key(supply), data: { received: { increment: 40 } } }),
      db.stockMovement.create({
        data: {
          ...scope,
          batchId,
          actorId: staff.id,
          kind: "RECEIVE",
          quantity: split ? 2 : 40,
          cost: split ? "500.00" : "10000.00",
          source: deliveryId,
        },
      }),
    ]);
    if (split) {
      await db.$transaction(async (tx) => {
        const posted = await post(tx, {
          ...scope,
          actorId: staff.id,
          source: secondDelivery,
          key: uuid(),
          command: "receive",
          kind: "receive",
          amount: "9500.00",
        });
        await tx.delivery.create({
          data: {
            ...where(secondDelivery),
            journalId: posted.id,
            staffId: staff.id,
            lineId: supply,
            accepted: 38,
            reference: uuid(),
          },
        });
        await tx.batch.create({
          data: {
            ...where(secondBatch),
            deliveryId: secondDelivery,
            quantity: 38,
            onHand: 38,
            totalCost: "9500.00",
          },
        });
        await tx.stockMovement.create({
          data: {
            ...scope,
            batchId: secondBatch,
            actorId: staff.id,
            kind: "RECEIVE",
            quantity: 38,
            cost: "9500.00",
            source: secondDelivery,
          },
        });
      });
    }
    await db.listing.create({
      data: {
        ...where(listingId),
        productId: quote.productId,
        pricedById: finance.id,
        price: split ? "412.25" : "350.00",
        published: true,
      },
    });
    const startsAt = new Date(Math.ceil(clock / 60) * 60000 + 3600000);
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
    const hold = async (pickupId = slotId) => {
      const view = await basket();
      const s = view.slots.items.find((s) => s.id === pickupId);
      const res = await buyer
        .save({
          action: "reserve",
          slotId: pickupId,
          key: uuid(),
          review: view.review,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })
        .expect(200);
      return res.body.orderId;
    };
    await buyer.save({ key: uuid(), action: "set", listingId, quantity: 30 }).expect(200);
    if (split) {
      await buyer.save({ key: uuid(), action: "set", listingId, quantity: 5 }).expect(200);
      const order = await hold();
      await buyer.command(cmd(order, "pay")).expect(200);
      await db.pickupSlot.update({ where: key(slotId), data: { startsAt: midnight } });
      for (const step of ["pack", "ready", "arrive"])
        await staff.shop("queue", cmd(order, step)).expect(200);
      const { body } = await buyer.http.get("/api/v1/receipt?orderId=" + order).expect(200);
      await staff.shop("queue", { ...cmd(order, "collect"), code: body.code }).expect(200);
      const previous = midnight.toISOString().slice(0, 10);
      const day = new Date(+midnight + 86400000).toISOString().slice(0, 10);
      const path = "/api/v1/shop/report?";
      const prior = (await staff.http.get(path + "to=" + previous).expect(200)).body;
      expect(prior.summary).toMatchObject({
        sales: "0.00",
        cash: "5000.00",
        inventory: "10000.00",
        available: 40,
      });
      for (const [batch, sales, cost, gross, units] of [
        ["", "2061.25", "1250.00", "811.25", 35],
        [batchId, "824.50", "500.00", "324.50", 0],
        [secondBatch, "1236.75", "750.00", "486.75", 35],
      ]) {
        const url = path + "from=" + day + "&to=" + day + (batch ? "&batch=" + batch : "");
        const screen = (await staff.http.get(url).expect(200)).body;
        expect(screen.summary).toMatchObject({
          sales,
          cost,
          gross,
          available: units,
          cash: "7061.25",
        });
        const csv = (await staff.http.get(url + "&format=csv").expect(200)).text;
        for (const [metric, value] of Object.entries(screen.summary))
          if (value !== null) expect(csv).toContain(metric + "," + value + ",");
        for (const row of screen.items) expect(csv).toContain(row.id);
      }
      return;
    }
    if (mode === "queue") {
      await db.pickupSlot.update({ where: key(slotId), data: { capacity: 21 } });
      await db.pickupSlot.create({
        data: {
          ...where(earlierId),
          staffId: staff.id,
          startsAt: new Date(+startsAt - 1800000),
          endsAt: startsAt,
          capacity: 1,
        },
      });
      const ids = [];
      for (let i = 0; i < 21; i++) {
        await buyer.save({ key: uuid(), action: "set", listingId, quantity: 1 }).expect(200);
        const order = await hold();
        await buyer.command(cmd(order, "pay")).expect(200);
        ids.push(order);
      }
      await buyer.save({ key: uuid(), action: "set", listingId, quantity: 1 }).expect(200);
      const earlier = await hold(earlierId);
      await buyer.command(cmd(earlier, "pay")).expect(200);
      const history = "/api/v1/shop/report?scope=deposits";
      const head = (await staff.http.get(history).expect(200)).body;
      expect(head.summary.prepaid).toBe(22);
      expect(head.items).toHaveLength(20);
      const tail = (await staff.http.get(history + "&cursor=" + head.next).expect(200)).body;
      expect(tail.next).toBeNull();
      const entries = [...head.items, ...tail.items];
      expect(new Set(entries.map((row) => row.id)).size).toBe(22);
      const exported = await staff.http.get(history + "&format=csv").expect(200);
      for (const item of entries) expect(exported.text).toContain(item.id);
      const queue = "/api/v1/shop/queue?status=PAID";
      const first = (await staff.http.get(queue).expect(200)).body;
      expect(first.items).toHaveLength(20);
      expect(first.next).toBe(first.items.at(-1).orderId);
      const next = (await staff.http.get(queue + "&cursor=" + first.next).expect(200)).body;
      expect(next.next).toBeNull();
      expect([...first.items, ...next.items].map((row) => row.orderId)).toEqual([
        earlier,
        ...ids.sort(),
      ]);
      await staff.http.get(queue + "&cursor=bad").expect(400);
      await staff.http.get("/api/v1/shop/queue?status=UNKNOWN").expect(400);
      await staff.http.get(queue + "&search=not-a-reference").expect(400);
      return;
    }
    if (mode === "caseD") {
      expect((await reconcile()).expected).toMatchObject({
        cash: "5000.00",
        advances: "0.00",
        inventory: "10000.00",
        profit: "0.00",
      });
      const id = await hold();
      expect((await reconcile()).expected.deposits).toBe("0.00");
      await buyer.command(cmd(id, "pay")).expect(200);
      expect((await reconcile()).expected).toMatchObject({
        cash: "15500.00",
        deposits: "10500.00",
        spendable: "5000.00",
        sales: "0.00",
      });
      const bill = {
        action: "record",
        key: uuid(),
        amount: "500.00",
        reference: expenseRef,
        category: "Transport",
        reason: "Campus delivery",
      };
      const record = (input) => finance.shop("expenses", input);
      const report = "/api/v1/shop/report";
      await staff.shop("expenses", bill).expect(403);
      await buyer.http.get(report + "?format=csv").expect(403);
      await record({ ...bill, amount: "5001.00" })
        .expect(409)
        .expect((r) => expect(r.body.code).toBe("INSUFFICIENT_FUNDS"));
      await record({ ...bill, amount: "0.00" }).expect(400);
      await record({ ...bill, amount: 500 }).expect(400);
      await record({ ...bill, at: "2020-01-01" }).expect(400);
      const before = (await staff.http.get(report).expect(200)).body;
      expect(before.summary).toMatchObject({
        deposits: "10500.00",
        prepaid: 1,
        cash: "15500.00",
        spendable: "5000.00",
        sales: "0.00",
        reserved: 30,
        available: 10,
        inventory: "10000.00",
        projected: "1000.00",
      });
      const stale = (await record(bill).expect(200)).body;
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
      const { body } = await buyer.http.get("/api/v1/receipt?orderId=" + id).expect(200);
      await staff.shop("queue", { ...cmd(id, "collect"), code: body.code }).expect(200);
      expect((await reconcile()).expected).toMatchObject({
        cash: "15500.00",
        deposits: "0.00",
        sales: "10500.00",
        cost: "7500.00",
        profit: "3000.00",
        inventory: "2500.00",
      });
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
      const movementKey = key(movements[0].id);
      try {
        await db.stockMovement.update({ where: movementKey, data: { cost: "7500.01" } });
        const mismatch = await reconcile(1);
        expect(mismatch.issues).toContainEqual(expect.objectContaining({ event: movements[0].id }));
        expect(
          (await db.stockMovement.findUniqueOrThrow({ where: movementKey })).cost.toFixed(2),
        ).toBe("7500.01");
      } finally {
        await db.stockMovement.update({ where: movementKey, data: { cost: movements[0].cost } });
      }
      await record({ ...bill, confirmation: stale.confirmation }).expect(409);
      const preview = (await record(bill).expect(200)).body;
      expect(preview.after).toBe("15000.00");
      const pay = { ...bill, confirmation: preview.confirmation };
      const [a, b] = await Promise.all([record(pay).expect(200), record(pay).expect(200)]);
      expect(a.body).toEqual(b.body);
      const result = await reconcile();
      expect(result.expected).toMatchObject({
        cash: "15000.00",
        inventory: "2500.00",
        capital: "15000.00",
        profit: "2500.00",
      });
      const billKey = key(a.body.expenseId);
      const correct = await db.expense.findUniqueOrThrow({ where: billKey });
      try {
        const changed = await db.expense.update({ where: billKey, data: { amount: "500.01" } });
        const mismatch = await reconcile(1);
        expect(mismatch.issues).toContainEqual(
          expect.objectContaining({
            event: a.body.expenseId,
            journal: a.body.journalId,
            problem: ["amount"],
          }),
        );
        expect(await db.expense.findUniqueOrThrow({ where: billKey })).toEqual(changed);
        expect((await fund()).cash.toFixed(2)).toBe("15000.00");
      } finally {
        await db.expense.update({ where: billKey, data: { amount: correct.amount } });
      }
      await record({ ...pay, amount: "100.00" }).expect(409);
      await record({ ...bill, key: uuid() }).expect(409);
      const screen = (await staff.http.get(report).expect(200)).body;
      expect(screen.summary).toMatchObject({
        sales: "10500.00",
        cost: "7500.00",
        gross: "3000.00",
        expenses: "500.00",
        operating: "2500.00",
        prepaid: 0,
        retained: "2500.00",
        cash: "15000.00",
        spendable: "15000.00",
        deposits: "0.00",
        advances: "0.00",
        inventory: "2500.00",
        available: 10,
        reserved: 0,
      });
      expect(JSON.stringify(screen)).not.toContain(expenseRef);
      expect((await finance.http.get(report + "?scope=expenses")).body.items[0].reference).toBe(
        expenseRef,
      );
      const csv = await staff.http.get(report + "?format=csv").expect(200);
      expect(csv.text).toContain("operating,2500.00,Cooperative");
      expect(csv.text).not.toContain(expenseRef);
      expect(csv.text.includes(body.code)).toBe(false);
      const filtered = (await staff.http.get(report + "?batch=" + batchId).expect(200)).body;
      expect(filtered.summary).toMatchObject({
        gross: "3000.00",
        operating: null,
        expenses: "500.00",
      });
      await staff.http.get(report + "?batch=" + uuid()).expect(404);
      await staff.http.get(report + "?from=2026-02-30").expect(400);
      const undo = {
        action: "reverse",
        expenseId: a.body.expenseId,
        reference: expenseRef + "-undo",
        reason: "Duplicate invoice",
        key: uuid(),
      };
      const review = (await record(undo).expect(200)).body;
      const reversal = { ...undo, confirmation: review.confirmation };
      await record(reversal).expect(200);
      await record(reversal).expect(200);
      expect((await reconcile()).expected.profit).toBe("3000.00");
      await record({ ...undo, key: uuid(), reference: expenseRef + "-again" }).expect(409);
      expect(await db.journal.count({ where: { ...scope, reversalOf: a.body.journalId } })).toBe(1);
      expect((await staff.http.get(report + "?scope=retained")).body.summary).toMatchObject({
        retained: "3000.00",
        cash: "15500.00",
        expenses: "0.00",
        operating: "3000.00",
      });
      return;
    }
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
    await exerciseQueue({
      staff,
      buyer,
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
      const ids = (
        await tx.customerOrder.findMany({
          where: { ...scope, slotId: { in: [slotId, earlierId] } },
        })
      ).map((row) => row.id);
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
      const bills = await tx.expense.findMany({
        where: { ...scope, reference: { startsWith: expenseRef } },
      });
      await tx.expense.deleteMany({ where: { ...scope, reference: { startsWith: expenseRef } } });
      for (const kind of ["expenseReversal", "expense"])
        await tx.journal.deleteMany({
          where: { ...scope, kind, id: { in: bills.map((b) => b.journalId) } },
        });
      await tx.handover.deleteMany({ where: selected });
      await tx.journal.deleteMany({ where: { ...sources, kind: { in: ["sale", "cost"] } } });
      const losses = await tx.stockLoss.findMany({ where: { ...scope, count: { batchId } } });
      if (await tx.stockMovement.count({ where: { ...scope, batchId, kind: "RECEIVE" } }))
        await tx.purchaseLine.update({ where: key(supply), data: { received: { decrement: 40 } } });
      await tx.stockMovement.deleteMany({
        where: { ...scope, batchId: { in: [batchId, secondBatch] } },
      });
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
      await tx.allocation.deleteMany({
        where: { ...scope, batchId: { in: [batchId, secondBatch] } },
      });
      await tx.orderLine.deleteMany({ where: selected });
      await tx.customerOrder.deleteMany({
        where: { ...scope, slotId: { in: [slotId, earlierId] } },
      });
      await tx.basketItem.deleteMany({ where: { ...scope, listingId } });
      await tx.pickupSlot.deleteMany({ where: { ...scope, id: { in: [slotId, earlierId] } } });
      await tx.listing.deleteMany({ where: where(listingId) });
      await tx.batch.deleteMany({ where: { ...scope, id: { in: [batchId, secondBatch] } } });
      await tx.delivery.deleteMany({
        where: { ...scope, id: { in: [deliveryId, secondDelivery] } },
      });
      await tx.journal.deleteMany({
        where: { ...scope, source: { in: [deliveryId, secondDelivery] }, kind: "receive" },
      });
    });
    await db.$disconnect();
  }
}

async function exerciseQueue({
  staff,
  buyer,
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
    const { body } = await buyer.http.get("/api/v1/receipt?orderId=" + id).expect(200);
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
    expect((await buyer.http.get("/api/v1/receipt?orderId=" + id)).body.code === null).toBe(true);
    expect((await fund()).deposits.toFixed(2)).toBe("0.00");
  }
  await buyer.http.get(path).expect(403);
  await finance.http.get(path).expect(403);
  const missed = (await pay(1)).orderId;
  await buyer.shop("queue", cmd(missed, "pack")).expect(403);
  await action(missed, "missed").expect(409);
  await time(now - 60000, now);
  const overdue = await queue("?status=MISSED");
  expect(overdue.body.items.some((i) => i.orderId === missed)).toBe(true);
  expect((await batch()).reserved).toBe(1);
  const refund = cmd(missed, "missed");
  await save(refund).expect(200);
  await save(refund).expect(200);
  await action(missed, "missed").expect(409);
  await released(missed);

  const left = (await pay(1)).orderId;
  await action(left, "arrive").expect(200);
  await action(left, "left").expect(409);
  await time(now - 60000, now);
  await action(left, "missed").expect(409);
  const departed = cmd(left, "left");
  await save(departed).expect(200);
  await save(departed).expect(200);
  await released(left);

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
  await action(id, "ready").expect(200);
  expect(await status()).toBe("READY");
  await save(collect).expect(409);
  await action(id, "arrive").expect(200);
  await action(id, "arrive").expect(409);
  await save(collect).expect(409);
  await time(now, now + 60000);
  const wrong = collect.code === "0000000000" ? "1111111111" : "0000000000";
  await save({ ...collect, code: wrong })
    .expect(409)
    .expect((r) => expect(r.body.code).toBe("INVALID_CODE"));
  // Force the first posting to fail after the allocation and movement writes.
  await db.fund.update({ where: scope, data: { deposits: "0.00" } });
  try {
    await save(collect).expect(409);
    expect(await batch()).toMatchObject({ reserved: 30, onHand: 40 });
    expect(await status()).toBe("READY");
    expect(await db.stockMovement.count({ where: { ...scope, batchId, kind: "CONSUME" } })).toBe(0);
    expect(
      await db.journal.count({ where: { ...scope, source: id, kind: { in: ["sale", "cost"] } } }),
    ).toBe(0);
    expect(await db.handover.count({ where: { ...scope, orderId: id } })).toBe(0);
  } finally {
    await db.fund.update({ where: scope, data: { deposits: "10500.00" } });
  }
  await reconcile();
  await db.fund.update({ where: scope, data: { inventory: "0.00" } });
  await save(collect).expect(409);
  expect(await batch()).toMatchObject({ reserved: 30, onHand: 40 });
  expect((await fund()).deposits.toFixed(2)).toBe("10500.00");
  await db.fund.update({ where: scope, data: { inventory: "10000.00" } });
  await db.customerOrder.update({ where: key(id), data: { arrivedAt: new Date(now - 37000) } });
  await Promise.all([save(collect).expect(200), save(collect).expect(200)]);
  await save({ ...collect, key: uuid() }).expect(409);
  await save({ ...collect, code: wrong }).expect(409);
  await buyer.command(cmd(id, "cancel")).expect(409);
  expect(await status()).toBe("COLLECTED");
  expect((await buyer.http.get("/api/v1/receipt?orderId=" + id)).body.code === null).toBe(true);
  const completed = (await queue("?status=COLLECTED&search=" + id)).body.items[0];
  expect(completed.waitSeconds).toBe(37);
  expect(Date.parse(completed.collectedAt) - Date.parse(completed.arrivedAt)).toBe(37000);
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
  await buyer.save({ key: uuid(), action: "set", listingId, quantity: 1 }).expect(200);
  const held = await hold();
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
  const unpaidRelease = { ...cmd(held, "release"), countId };
  await save({ ...unpaidRelease, action: "damage" }).expect(409);
  await save(unpaidRelease).expect(200);
  await save(unpaidRelease).expect(200);
  expect(await events(held)).toHaveLength(0);
  expect((await batch()).reserved).toBe(1);
  expect((await slot()).committed).toBe(2);
  await save(damage)
    .expect(409)
    .expect((r) => expect(r.body.code).toBe("STOCK_BLOCKED"));
  // The blocked attempt counted once. Four more attempts exhaust this order's window.
  const invalid = damage.code === "0000000000" ? "1111111111" : "0000000000";
  for (let attempt = 0; attempt < 4; attempt++)
    await save({ ...damage, code: invalid, key: uuid() }).expect(409);
  await save(damage).expect(429);
  await save({ ...cmd(damage.orderId, "release"), countId }).expect(409);
  const release = { ...cmd(damage.orderId, "damage"), countId };
  await save({ ...release, countId: uuid() }).expect(409);
  await save(release).expect(200);
  await save(release).expect(200);
  await released(damage.orderId);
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
  const collected = results[0].status === 200;
  expect(await db.handover.count({ where: { ...scope, orderId: race.orderId } })).toBe(
    Number(collected),
  );
  expect((await batch()).onHand).toBe(collected ? 8 : 9);
  expect((await batch()).reserved).toBe(0);
  expect((await fund()).deposits.toFixed(2)).toBe("0.00");
  if (!collected) await released(race.orderId);
  await reconcile();
}
