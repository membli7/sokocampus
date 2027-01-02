import "./environment.js";
import { randomUUID as uuid } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import request from "supertest";
import { backend } from "../../scripts/backend.js";
import { buyerApi } from "../support/buyers.js";
import { campus, database as db, supplyFixture } from "@soko/db";

const scope = { cooperativeId: campus };
const where = (id) => ({ ...scope, id });
const key = (id) => ({ cooperativeId_id: where(id) });
const worker = (...args) =>
  promisify(execFile)(process.execPath, [
    "scripts/jobs.js",
    "integration",
    ...(args.length ? args : ["once"]),
  ]);
const past = new Date(Date.now() - 60000);

// Hold the final allocation so the native worker cannot finish its transaction.
// A separate, short transaction probes the final batch without blocking the worker.
async function interruptRelease(jobId, last) {
  const url = new URL(process.env.DATABASE_URL);
  expect([url.hostname, url.pathname]).toEqual(["127.0.0.1", "/soko_integration"]);
  await db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw`SELECT id FROM Allocation
      WHERE cooperativeId=${campus} AND id=${last.id} FOR UPDATE`;
      expect(locked).toHaveLength(1);
      const child = backend("worker", { ...process.env, SOKO_JOB: "once" }, [
        "ignore",
        "ignore",
        "inherit",
      ]);
      const exit = once(child, "exit");
      try {
        for (let i = 0; i < 200; i++) {
          await delay(25);
          const job = await tx.outboxJob.findUniqueOrThrow({ where: key(jobId) });
          if (job.state !== "LEASED") continue;
          const [free] = await db.$transaction([
            db.$queryRaw`SELECT id FROM Batch
            WHERE cooperativeId=${campus} AND id=${last.batchId} FOR UPDATE SKIP LOCKED`,
          ]);
          if (!free.length) return;
        }
        throw Error("Worker did not lock reserved stock");
      } finally {
        child.kill("SIGKILL");
        expect(await exit).toEqual([null, "SIGKILL"]);
      }
    },
    { isolationLevel: "ReadCommitted", timeout: 15000 },
  );
  // Wait for MySQL to unwind the disconnected worker transaction.
  await db.$transaction([
    db.$queryRaw`SELECT id FROM OutboxJob WHERE cooperativeId=${campus} AND id=${jobId} FOR UPDATE`,
  ]);
}

async function recoverSplitHold(held, allocations, slot, batchIds) {
  const job = await db.outboxJob.findFirstOrThrow({
    where: { ...scope, operation: "hold-expiry", source: held.id },
  });
  const update = (data) => db.outboxJob.update({ where: key(job.id), data });
  const read = () => db.outboxJob.findUniqueOrThrow({ where: key(job.id) });
  const releases = () =>
    db.stockMovement.findMany({
      where: { ...scope, kind: "RELEASE", allocationId: { in: allocations.map((a) => a.id) } },
    });
  async function checkStock(expired) {
    expect(await db.customerOrder.findUnique({ where: key(held.id) })).toMatchObject({
      state: expired ? "EXPIRED" : "HELD",
    });
    expect((await slot()).committed).toBe(expired ? 0 : 1);
    expect(await db.paymentEvent.count({ where: { ...scope, orderId: held.id } })).toBe(0);
    for (const [i, id] of batchIds.entries()) {
      expect(await db.batch.findUnique({ where: key(id) })).toMatchObject({
        reserved: expired ? 0 : 1,
        onHand: i + 1,
        blocked: !!i,
      });
    }
    expect(await releases()).toHaveLength(expired ? 2 : 0);
  }
  await db.customerOrder.update({
    where: key(held.id),
    data: { createdAt: new Date(+past - 60000), expiresAt: past },
  });
  // One of the two reservations is missing. Even the valid half must stay held.
  const setPart = (state) =>
    db.allocation.update({ where: key(allocations[0].id), data: { state } });
  await setPart("RELEASED");
  await update({ dueAt: past });
  await worker();
  expect(await read()).toMatchObject({ state: "PENDING", attempts: 1, leaseToken: null });
  await checkStock(false);
  await setPart("RESERVED");
  await update({ dueAt: past });
  // On Windows the child can be a WSL launcher. Never signal the launcher.
  const native = process.platform === "linux";
  if (native) {
    await interruptRelease(job.id, allocations[1]);
    const claim = await read();
    expect(claim).toMatchObject({ state: "LEASED", attempts: 2 });
    await worker();
    expect(await read()).toEqual(claim);
    await checkStock(false);
    await update({ leaseUntil: past });
  }
  await Promise.all([worker(), worker()]);
  await worker();
  expect(await read()).toMatchObject({
    state: "DONE",
    attempts: native ? 3 : 2,
    leaseToken: null,
    leaseUntil: null,
  });
  await checkStock(true);
  const movements = await releases();
  for (const a of allocations) {
    expect(await db.allocation.findUnique({ where: key(a.id) })).toMatchObject({
      state: "RELEASED",
    });
    const movement = movements.find((m) => m.allocationId === a.id);
    expect(movement).toMatchObject({
      batchId: a.batchId,
      actorId: held.buyerId,
      quantity: a.quantity,
      source: "expiry:" + a.id,
    });
    expect(movement.cost.toFixed(2)).toBe(a.cost.toFixed(2));
  }
}

test("buyer isolation, price review, competing holds, expiry and mixed FIFO costs", async () => {
  const { app, signed, path } = await buyerApi();
  const listingId = uuid(),
    slotId = uuid(),
    batchIds = [uuid(), uuid()],
    deliveries = [uuid(), uuid()];
  const buyers = [];
  try {
    const staff = await signed("STAFF"),
      finance = await signed("TREASURER");
    buyers.push(await signed("BUYER"), await signed("BUYER"));
    const [a, b] = buyers;
    await request(app.getHttpServer()).get(path).expect(401);
    await staff.http.get(path).expect(403);
    const supply = await supplyFixture(campus, finance.username, "tests");
    const quote = await db.farmerQuote.findFirstOrThrow({
      where: { ...scope, series: "supply-001" },
    });
    await db.listing.create({
      data: {
        ...where(listingId),
        productId: quote.productId,
        pricedById: finance.id,
        price: "350.50",
        published: true,
      },
    });
    for (const i of [0, 1]) {
      await db.delivery.create({
        data: {
          ...where(deliveries[i]),
          staffId: staff.id,
          lineId: supply,
          accepted: i ? 2 : 1,
          reference: uuid(),
        },
      });
      await db.batch.create({
        data: {
          ...where(batchIds[i]),
          deliveryId: deliveries[i],
          createdAt: new Date(Date.now() - 5000 + i * 1000),
          quantity: i ? 2 : 1,
          onHand: i ? 2 : 1,
          totalCost: i ? "600.01" : "250.00",
          extraCentUnits: i,
          blocked: !!i,
        },
      });
    }
    const startsAt = new Date(Math.ceil(Date.now() / 60000) * 60000 + 360000);
    await db.pickupSlot.create({
      data: {
        ...where(slotId),
        staffId: staff.id,
        startsAt,
        endsAt: new Date(+startsAt + 1800000),
        capacity: 2,
      },
    });
    const set = (quantity) => ({ key: uuid(), action: "set", quantity, listingId });
    const get = async (user) => (await user.http.get(path).expect(200)).body;
    const reserve = async (user) => {
      const { review, slots } = await get(user);
      const { startsAt, endsAt } = slots.items.find((s) => s.id === slotId);
      return { action: "reserve", key: uuid(), review, slotId, startsAt, endsAt };
    };
    await staff.save(set(1)).expect(403);
    await a.save({ ...set(1), total: "1.00" }).expect(400);
    await a.save(set(2)).expect(409);
    await a.save(set(1)).expect(200);
    expect((await get(b)).items).toHaveLength(0);
    await a.save(set(0)).expect(200);
    expect((await get(a)).total).toBe("0.00");
    for (const u of buyers) await u.save(set(1)).expect(200);
    const stale = await reserve(a);
    await db.listing.update({ where: key(listingId), data: { price: "351.00" } });
    await a.save(stale).expect(409);
    const slot = () => db.pickupSlot.findUniqueOrThrow({ where: key(slotId) });
    expect((await slot()).committed).toBe(0);
    const orderScope = { ...scope, slotId };
    async function race(reason) {
      const commands = await Promise.all(buyers.map(reserve));
      const replies = await Promise.all(buyers.map((u, i) => u.save(commands[i])));
      expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = replies.findIndex((r) => r.status === 200);
      const loser = 1 - winner;
      expect(replies[loser].body.code).toBe(reason);
      const saved = replies[winner].body;
      await buyers[winner].save(commands[winner]).expect(200, saved);
      await buyers[winner].save({ ...commands[winner], key: uuid() }).expect(409);
      expect((await get(buyers[loser])).hold).toBeUndefined();
      expect((await get(buyers[loser])).items).toHaveLength(1);
      expect((await slot()).committed).toBe(1);
      expect(await db.customerOrder.count({ where: { ...orderScope, state: "HELD" } })).toBe(1);
      const order = await db.customerOrder.findUniqueOrThrow({ where: key(saved.orderId) });
      expect(order.expiresAt).toEqual(startsAt);
      const job = await db.outboxJob.findFirstOrThrow({ where: { ...scope, source: order.id } });
      expect(job.dueAt).toEqual(order.expiresAt);
      await db.listing.update({ where: key(listingId), data: { price: "400.00" } });
      expect((await get(buyers[winner])).total).toBe(saved.total);
      await buyers[winner].save(set(0)).expect(409);
      const expire = { action: "expire", orderId: order.id, key: uuid() };
      await buyers[winner].save(expire).expect(409);
      await db.customerOrder.update({
        where: key(order.id),
        data: { createdAt: new Date(Date.now() - 120000), expiresAt: past },
      });
      if (reason === "OUT_OF_STOCK") {
        await db.outboxJob.update({ where: key(job.id), data: { dueAt: past } });
        await worker();
      } else await buyers[winner].save(expire).expect(200);
      expect((await slot()).committed).toBe(0);
      expect((await get(buyers[winner])).items).toHaveLength(1);
      expect(
        await db.allocation.count({
          where: { ...scope, batchId: { in: batchIds }, state: "RESERVED" },
        }),
      ).toBe(0);
    }
    await race("OUT_OF_STOCK");
    await db.batch.update({ where: key(batchIds[1]), data: { blocked: false } });
    await db.pickupSlot.update({ where: key(slotId), data: { capacity: 1 } });
    await race("SLOT_UNAVAILABLE");
    await a.save(set(2)).expect(200);
    expect((await get(a)).total).toBe("800.00");
    const change = await reserve(a);
    await db.pickupSlot.update({
      where: key(slotId),
      data: { startsAt: new Date(+startsAt + 3600000), endsAt: new Date(+startsAt + 5400000) },
    });
    await a.save(change).expect(409);
    const { body } = await a.save(await reserve(a)).expect(200);
    const held = await db.customerOrder.findUniqueOrThrow({ where: key(body.orderId) });
    expect(+held.expiresAt - Number(held.createdAt)).toBe(900000);
    const allocations = await db.allocation.findMany({
      where: { ...scope, state: "RESERVED", batchId: { in: batchIds } },
      orderBy: { batchId: "asc" },
    });
    expect(allocations.map((row) => row.cost.toFixed(2)).sort()).toEqual(["250.00", "300.01"]);
    expect(
      (await a.http.get("/api/v1/market")).body.find((item) => item.id === listingId).available,
    ).toBe(1);
    await b.save(set(1)).expect(200);
    await db.batch.update({ where: key(batchIds[1]), data: { blocked: true } });
    // One of two reserved batches is disputed. Neither part can be paid.
    expect((await get(a)).hold.pickupPaused).toBe(true);
    await a
      .command({ action: "pay", orderId: body.orderId, key: uuid() })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe("STOCK_BLOCKED"));
    expect((await get(a)).hold.orderId).toBe(body.orderId);
    await b.save(set(1)).expect(409);
    await b.save(set(0)).expect(200);
    await recoverSplitHold(held, allocations, slot, batchIds);
    const restored = await get(a);
    expect(restored.hold).toBeUndefined();
    expect(restored.items).toMatchObject([{ quantity: 2 }]);
  } finally {
    await app.close();
    const orderIds = (await db.customerOrder.findMany({ where: { ...scope, slotId } })).map(
      (o) => o.id,
    );
    await db.outboxJob.deleteMany({ where: { ...scope, source: { in: orderIds } } });
    const batchId = { in: batchIds };
    await db.stockMovement.deleteMany({ where: { ...scope, batchId } });
    await db.allocation.deleteMany({ where: { ...scope, batchId } });
    await db.orderLine.deleteMany({ where: { ...scope, listingId } });
    await db.customerOrder.deleteMany({ where: { ...scope, slotId } });
    await db.basketItem.deleteMany({ where: { ...scope, listingId } });
    await db.pickupSlot.deleteMany({ where: where(slotId) });
    await db.listing.deleteMany({ where: where(listingId) });
    await db.batch.deleteMany({ where: { ...scope, id: batchId } });
    await db.delivery.deleteMany({ where: { ...scope, id: { in: deliveries } } });
    await db.$disconnect();
  }
});
