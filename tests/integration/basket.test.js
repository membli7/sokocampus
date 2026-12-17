import "./environment.js";
import { randomUUID as uuid } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import request from "supertest";
import { createApi } from "../support/api.js";
import { campus, database as db, manage, token, supplyFixture } from "@soko/db";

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

test("buyer isolation, price review, competing holds, expiry and mixed FIFO costs", async () => {
  process.env.WEB_PORT = "3100";
  const { app } = await createApi();
  const path = "/api/v1/basket",
    identity = "/api/v1/identity";
  const password = token();
  async function signed(role) {
    const username = "pk-" + token().slice(0, 12);
    await manage("tests", "create", username, [role], password);
    const http = request.agent(app.getHttpServer());
    const origin = "http://127.0.0.1:3100";
    const anonymous = await http.get(identity).expect(200);
    const login = await http
      .post(identity)
      .set("Origin", origin)
      .set("X-CSRF", anonymous.body.csrf)
      .send({ action: "login", username, password })
      .expect(200);
    const csrf = login.body.csrf ?? (await http.get(identity)).body.csrf;
    const { id } = await db.account.findUniqueOrThrow({ where: { username } });
    return {
      username,
      id,
      http,
      save: (body) => http.post(path).set("Origin", origin).set("X-CSRF", csrf).send(body),
    };
  }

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
    });
    expect(allocations.map((row) => row.cost.toFixed(2)).sort()).toEqual(["250.00", "300.01"]);
    expect(
      (await a.http.get("/api/v1/market")).body.find((item) => item.id === listingId).available,
    ).toBe(1);
    await b.save(set(1)).expect(200);
    await db.batch.update({ where: key(batchIds[1]), data: { blocked: true } });
    await b.save(set(1)).expect(409);
    await b.save(set(0)).expect(200);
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
