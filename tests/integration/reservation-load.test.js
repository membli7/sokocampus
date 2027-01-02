import "./environment.js";
import { randomUUID as uuid } from "node:crypto";
import { availableParallelism, cpus, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { campus, database as db, supplyFixture } from "@soko/db";
import { buyerApi } from "../support/buyers.js";

const scope = { cooperativeId: campus };
const key = (id) => ({ cooperativeId_id: { ...scope, id } });
const concurrency = 10;
const rounds = 10;

// Settle the entire wave before inspecting the database or tearing down fixtures.
// Report only status codes, never a request, session or response body.
async function wave(requests, samples) {
  const results = await Promise.allSettled(
    requests.map(async (request) => {
      const start = performance.now();
      const response = await request;
      samples?.push({ ms: performance.now() - start, status: response.status });
      return response;
    }),
  );
  const failures = results.filter((r) => r.status === "rejected" || r.value.status !== 200);
  expect(failures.map((r) => (r.status === "rejected" ? "transport" : r.value.status))).toEqual([]);
  return results.map((r) => r.value.body);
}

test("ten signed-in buyers reserve and release shared FIFO stock 100 times", async () => {
  const url = new URL(process.env.DATABASE_URL);
  expect([url.hostname, url.pathname]).toEqual(["127.0.0.1", "/soko_integration"]);
  const { app, signed, path } = await buyerApi();
  const listingId = uuid(),
    slotId = uuid();
  const batches = [15, 25].map((quantity) => ({ id: uuid(), deliveryId: uuid(), quantity }));
  const batchFilter = { ...scope, batchId: { in: batches.map((b) => b.id) } };
  const orderFilter = { ...scope, slotId };
  const balances = async () => ({
    fund: await db.fund.findUniqueOrThrow({ where: scope }),
    entries: await db.journal.count({ where: scope }),
  });
  const buyers = [];
  try {
    const finance = await signed("TREASURER");
    const staff = await signed("STAFF");
    const lineId = await supplyFixture(campus, finance.username, "tests");
    const { productId } = await db.farmerQuote.findFirstOrThrow({
      where: { ...scope, series: "supply-001" },
    });
    await db.listing.create({
      data: {
        ...scope,
        id: listingId,
        productId,
        pricedById: finance.id,
        price: "350.00",
        published: true,
      },
    });
    for (const [i, { id, deliveryId, quantity }] of batches.entries()) {
      await db.delivery.create({
        data: {
          ...scope,
          id: deliveryId,
          staffId: staff.id,
          lineId,
          accepted: quantity,
          reference: uuid(),
        },
      });
      await db.batch.create({
        data: {
          ...scope,
          id,
          deliveryId,
          quantity,
          onHand: quantity,
          totalCost: i === 0 ? "3750.00" : "6250.00",
          createdAt: new Date(Date.now() - 5000 + i * 1000),
        },
      });
    }
    const start = Math.ceil(Date.now() / 60000) * 60000 + 3600000;
    await db.pickupSlot.create({
      data: {
        ...scope,
        id: slotId,
        staffId: staff.id,
        startsAt: new Date(start),
        endsAt: new Date(start + 1800000),
        capacity: 20,
      },
    });
    for (let i = 0; i < concurrency; i++) buyers.push(await signed("BUYER"));
    await wave(buyers.map((b) => b.save({ action: "set", key: uuid(), listingId, quantity: 2 })));
    const baskets = await wave(buyers.map((b) => b.http.get(path)));
    const commands = baskets.map(({ review, slots }) => {
      const { startsAt, endsAt } = slots.items.find((slot) => slot.id === slotId);
      return { action: "reserve", slotId, startsAt, endsAt, review };
    });
    const initial = await balances();
    async function verifyStock(held) {
      expect(await db.pickupSlot.findUnique({ where: key(slotId) })).toMatchObject({
        committed: held ? concurrency : 0,
      });
      // The odd first batch forces one two-unit order to span both batches.
      for (const [i, batch] of batches.entries()) {
        expect(await db.batch.findUnique({ where: key(batch.id) })).toMatchObject({
          onHand: batch.quantity,
          reserved: held ? [15, 5][i] : 0,
        });
      }
      expect(await db.allocation.count({ where: { ...batchFilter, state: "RESERVED" } })).toBe(
        held ? 11 : 0,
      );
      expect(await balances()).toEqual(initial);
    }
    const samples = [];
    const owners = new Map();
    const began = performance.now();
    for (let round = 0; round < rounds; round++) {
      const orders = await wave(
        buyers.map((buyer, i) => buyer.save({ ...commands[i], key: uuid() })),
        samples,
      );
      for (const [i, order] of orders.entries()) {
        expect(order.total).toBe("700.00");
        owners.set(order.orderId, buyers[i].id);
      }
      expect(owners.size).toBe((round + 1) * concurrency);
      await verifyStock(true);
      await wave(
        buyers.map((buyer, i) =>
          buyer.command({ action: "cancel", orderId: orders[i].orderId, key: uuid() }),
        ),
      );
      await verifyStock(false);
    }
    const durationMs = Math.round(performance.now() - began);
    const closed = await db.customerOrder.findMany({
      where: orderFilter,
      include: {
        orderLineOrderRows: {
          include: { allocationLineRows: { include: { stockMovementAllocationRows: true } } },
        },
      },
    });
    expect(closed).toHaveLength(owners.size);
    for (const order of closed) {
      expect(order.state).toBe("CANCELLED");
      expect(order.buyerId).toBe(owners.get(order.id));
      expect(order.orderLineOrderRows).toHaveLength(1);
      const [line] = order.orderLineOrderRows;
      expect(line).toMatchObject({ listingId, quantity: 2 });
      expect(line.allocationLineRows.reduce((n, a) => n + a.quantity, 0)).toBe(2);
      for (const a of line.allocationLineRows) {
        expect(a.state).toBe("RELEASED");
        expect(a.cost.toFixed(2)).toBe(a.quantity === 1 ? "250.00" : "500.00");
        const movements = a.stockMovementAllocationRows;
        expect(movements.map((m) => m.kind).sort()).toEqual(["RELEASE", "RESERVE"]);
        for (const m of movements) {
          expect(m).toMatchObject({
            actorId: order.buyerId,
            batchId: a.batchId,
            quantity: a.quantity,
          });
          expect(m.cost.toFixed(2)).toBe(a.cost.toFixed(2));
        }
      }
    }
    const ids = { in: [...owners.keys()] };
    expect(await db.paymentEvent.count({ where: { ...scope, orderId: ids } })).toBe(0);
    const jobs = await db.outboxJob.findMany({
      where: { ...scope, operation: "hold-expiry", source: ids },
      select: { source: true },
    });
    expect(jobs.map((j) => j.source).sort()).toEqual([...owners.keys()].sort());
    expect(samples).toHaveLength(rounds * concurrency);
    const latency = samples.map((s) => s.ms).sort((a, b) => a - b);
    const p95 = latency[Math.ceil(samples.length * 0.95) - 1];
    const [server] = await db.$queryRaw`SELECT VERSION() AS version`;
    console.log(
      JSON.stringify({
        operation: "reservation-baseline",
        concurrency,
        requests: samples.length,
        errors: samples.filter((s) => s.status !== 200).length,
        durationMs,
        p95Ms: Number(p95.toFixed(2)),
        stock: [15, 25],
        capacity: 20,
        unitsPerBuyer: 2,
        node: process.version,
        mysql: server.version,
        platform: process.platform,
        arch: process.arch,
        cpu: cpus()[0]?.model,
        parallelism: availableParallelism(),
        memoryMiB: Math.round(totalmem() / 1048576),
      }),
    );
    expect(p95).toBeLessThan(2000);
  } finally {
    await app.close();
    const orders = await db.customerOrder.findMany({ where: orderFilter, select: { id: true } });
    await db.outboxJob.deleteMany({ where: { ...scope, source: { in: orders.map((o) => o.id) } } });
    await db.stockMovement.deleteMany({ where: batchFilter });
    await db.allocation.deleteMany({ where: batchFilter });
    await db.orderLine.deleteMany({ where: { ...scope, listingId } });
    await db.customerOrder.deleteMany({ where: orderFilter });
    await db.basketItem.deleteMany({ where: { ...scope, listingId } });
    await db.pickupSlot.deleteMany({ where: { ...scope, id: slotId } });
    await db.listing.deleteMany({ where: { ...scope, id: listingId } });
    await db.batch.deleteMany({ where: { ...scope, id: batchFilter.batchId } });
    await db.delivery.deleteMany({
      where: { ...scope, id: { in: batches.map((b) => b.deliveryId) } },
    });
    await db.$disconnect();
  }
}, 120000);
