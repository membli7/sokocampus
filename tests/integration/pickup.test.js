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

test("staff scheduling, slot-start recovery and fenced expiry under competing workers", async () => {
  process.env.WEB_PORT = "3100";
  const { app } = await createApi();
  const path = "/api/v1/shop/slots",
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
  const deliveryId = uuid(),
    batchId = uuid(),
    listingId = uuid(),
    productId = uuid(),
    orderId = uuid(),
    paidId = uuid(),
    lineId = uuid(),
    allocationId = uuid();
  let slotId;
  try {
    const staff = await signed("STAFF"),
      buyer = await signed("BUYER"),
      finance = await signed("TREASURER");
    const body = {
      key: uuid(),
      startsAt: "2091-02-12T09:00:00Z",
      endsAt: "2091-02-12T10:00:00Z",
      capacity: 3,
    };
    await request(app.getHttpServer()).get(path).expect(401);
    for (const actor of [buyer, finance]) {
      await actor.http.get(path).expect(403);
      await actor.save(body).expect(403);
    }
    await staff.save({ ...body, committed: 1 }).expect(400);
    await staff.save({ ...body, capacity: 0 }).expect(400);
    await staff.save({ ...body, startsAt: "2000-01-01T00:00:00Z" }).expect(409);
    const saved = await staff.save(body).expect(200);
    slotId = saved.body.id;
    await staff.save(body).expect(200, saved.body);
    await staff.save({ ...body, capacity: 4 }).expect(409);
    await staff.save({ ...body, key: uuid() }).expect(409);
    const edit = { ...body, id: slotId, startsAt: "2091-02-12T09:30:00Z" };
    await staff.save({ ...edit, key: uuid() }).expect(200);
    expect((await staff.http.get(path).expect(200)).body.items).toContainEqual({
      ...whereForSlot(edit),
      committed: 0,
    });
    const job = await db.outboxJob.findFirstOrThrow({ where: { ...scope, source: slotId } });
    expect(job.dueAt).toEqual(new Date(edit.startsAt));
    const supply = await supplyFixture(campus, finance.username, "tests");
    await db.delivery.create({
      data: {
        ...where(deliveryId),
        lineId: supply,
        staffId: staff.id,
        reference: uuid(),
        accepted: 1,
      },
    });
    await db.batch.create({
      data: {
        ...where(batchId),
        deliveryId,
        quantity: 1,
        onHand: 1,
        reserved: 1,
        totalCost: "250.00",
      },
    });
    await db.product.create({
      data: { ...where(productId), name: uuid(), grade: "A", unit: "box" },
    });
    await db.listing.create({
      data: {
        ...where(listingId),
        pricedById: finance.id,
        productId,
        price: "350.00",
        published: false,
      },
    });
    const hold = {
      ...scope,
      buyerId: buyer.id,
      slotId,
      createdAt: new Date(Date.now() - 120000),
      expiresAt: past,
      total: "350.00",
    };
    await db.customerOrder.createMany({
      data: [
        { ...hold, id: orderId, state: "HELD" },
        { ...hold, id: paidId, state: "PAID" },
      ],
    });
    await db.orderLine.create({
      data: { ...where(lineId), orderId, listingId, quantity: 1, unitPrice: "350.00" },
    });
    await db.allocation.create({
      data: {
        ...where(allocationId),
        lineId,
        batchId,
        quantity: 1,
        cost: "250.00",
        state: "RESERVED",
      },
    });
    const slot = () => db.pickupSlot.findUniqueOrThrow({ where: key(slotId) });
    await db.pickupSlot.update({ where: key(slotId), data: { committed: 2 } });
    await staff.save({ ...edit, key: uuid(), capacity: 1 }).expect(409);
    await staff.save({ ...body, id: slotId, key: uuid() }).expect(409);
    await staff.save({ ...edit, key: uuid(), capacity: 2 }).expect(200);
    // A due hold can expire before slot start. An inconsistent batch must roll back
    // the slot release too. Remove the fixture job to exercise the slot-start backstop.
    const early = await db.outboxJob.create({
      data: { ...scope, operation: "hold-expiry", source: orderId, state: "PENDING", dueAt: past },
    });
    // A line with no active allocations must not silently free a pickup.
    const setAllocation = (state) =>
      db.allocation.update({ where: key(allocationId), data: { state } });
    await setAllocation("RELEASED");
    await worker();
    expect((await slot()).committed).toBe(2);
    expect(await db.customerOrder.findUnique({ where: key(orderId) })).toMatchObject({
      state: "HELD",
    });
    expect(await db.outboxJob.findUnique({ where: key(early.id) })).toMatchObject({
      state: "PENDING",
      attempts: 1,
    });
    await setAllocation("RESERVED");
    await db.outboxJob.update({ where: key(early.id), data: { dueAt: past } });
    await db.batch.update({ where: key(batchId), data: { reserved: 0 } });
    await worker();
    expect((await slot()).committed).toBe(2);
    expect(await db.outboxJob.findUnique({ where: key(early.id) })).toMatchObject({
      state: "PENDING",
      attempts: 2,
    });
    await db.batch.update({ where: key(batchId), data: { reserved: 1 } });
    await db.outboxJob.delete({ where: key(early.id) });
    // Crash after claim. A live lease must be respected.
    const change = (data) => db.outboxJob.update({ where: key(job.id), data });
    await change({
      state: "LEASED",
      leaseToken: uuid(),
      leaseUntil: new Date(Date.now() + 60000),
      attempts: 1,
      dueAt: past,
    });
    await worker();
    expect((await slot()).committed).toBe(2);
    await db.pickupSlot.update({ where: key(slotId), data: { startsAt: past } });
    await change({ leaseUntil: past });
    await Promise.all([worker(), worker()]);
    expect(await db.outboxJob.findUnique({ where: key(job.id) })).toMatchObject({
      state: "DONE",
      attempts: 2,
    });
    expect((await slot()).committed).toBe(1);
    expect(await db.customerOrder.findUnique({ where: key(orderId) })).toMatchObject({
      state: "EXPIRED",
    });
    expect(await db.customerOrder.findUnique({ where: key(paidId) })).toMatchObject({
      state: "PAID",
    });
    expect(await db.batch.findUnique({ where: key(batchId) })).toMatchObject({
      reserved: 0,
      onHand: 1,
    });
    expect(await db.allocation.findUnique({ where: key(allocationId) })).toMatchObject({
      state: "RELEASED",
    });
    const expiry = await db.outboxJob.findFirstOrThrow({ where: { ...scope, source: orderId } });
    // Simulate a broken source link. Repair it before operator replay.
    const update = (data) => db.outboxJob.update({ where: key(expiry.id), data });
    await update({ source: allocationId, state: "PENDING", attempts: 0, dueAt: past });
    for (let i = 1; i <= 3; i++) {
      await worker();
      const failed = await db.outboxJob.findUnique({ where: key(expiry.id) });
      expect(failed).toMatchObject({
        attempts: i,
        state: i === 3 ? "EXHAUSTED" : "PENDING",
        leaseToken: null,
      });
      await update({ dueAt: past });
    }
    await update({ source: orderId });
    await worker("replay", expiry.id);
    await worker();
    expect((await slot()).committed).toBe(1);
    expect(
      await db.stockMovement.count({ where: { ...scope, allocationId, kind: "RELEASE" } }),
    ).toBe(1);
    expect(await db.outboxJob.findUnique({ where: key(expiry.id) })).toMatchObject({
      state: "DONE",
      attempts: 1,
    });
  } finally {
    await app.close();
    await db.outboxJob.deleteMany({
      where: { ...scope, source: { in: [slotId, orderId, allocationId].filter(Boolean) } },
    });
    await db.stockMovement.deleteMany({ where: { ...scope, allocationId } });
    for (const [model, id] of [
      ["allocation", allocationId],
      ["orderLine", lineId],
      ["customerOrder", orderId],
      ["customerOrder", paidId],
      ["pickupSlot", slotId],
      ["listing", listingId],
      ["product", productId],
      ["batch", batchId],
      ["delivery", deliveryId],
    ]) {
      if (id) await db[model].deleteMany({ where: where(id) });
    }
    await db.$disconnect();
  }
});
function whereForSlot({ id, startsAt, endsAt, capacity }) {
  return { id, startsAt, endsAt, capacity };
}
