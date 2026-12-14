import "./environment";
import request from "supertest";
import { createApi } from "@soko/api";
import { campus, database, manage, supplyFixture, token } from "@soko/db";

test("paid supplies are replay-safe, scoped, read-only and do not create inventory", async () => {
  process.env.WEB_PORT = "3100";
  const { app } = await createApi();
  await app.init();
  const path = "/api/v1/shop/incoming",
    identity = "/api/v1/identity";
  const password = token();
  const prefix = "s-" + token().slice(0, 10);
  const where = { cooperativeId: campus };
  async function signed(role: "STAFF" | "TREASURER" | "BUYER") {
    const username = prefix + role.toLowerCase();
    await manage("tests", "create", username, [role], password);
    const http = request.agent(app.getHttpServer());
    const { body } = await http.get(identity);
    await http
      .post(identity)
      .set("Origin", "http://127.0.0.1:3100")
      .set("X-CSRF", body.csrf)
      .send({ action: "login", username, password })
      .expect(200);
    return { http, username };
  }
  try {
    await request(app.getHttpServer()).get(path).expect(401);
    const buyer = await signed("BUYER"),
      staff = await signed("STAFF"),
      finance = await signed("TREASURER");
    await buyer.http.get(path).expect(403);
    await expect(supplyFixture(campus, staff.username, "test")).rejects.toThrow();
    const run = () => supplyFixture(campus, finance.username, "test");
    const [id, replay] = await Promise.all([run(), run()]);
    expect(id).toBe(replay);
    const balance = await database.fund.findUniqueOrThrow({ where });
    expect([balance.cash, balance.advances, balance.inventory].map((x) => x.toFixed(2))).toEqual([
      "5000.00",
      "10000.00",
      "0.00",
    ]);
    expect(await database.journal.count({ where })).toBe(2);
    expect(await database.listing.count({ where })).toBe(0);
    expect(await database.batch.count({ where })).toBe(0);
    const other = token().slice(0, 32);
    await database.account.create({
      data: {
        username: other,
        passwordHash: "disabled",
        memberships: {
          create: {
            cooperative: { create: { id: other } },
            grants: { create: { role: "TREASURER" } },
          },
        },
      },
    });
    await supplyFixture(other, other, "test");
    const expected = [
      {
        id,
        reference: "supply-001",
        supplier: "Mwangaza Farm",
        product: "Tomatoes",
        grade: "A",
        unit: "box",
        ordered: 40,
        received: 0,
        refunded: 0,
        outstanding: 40,
      },
    ];
    for (const { http } of [staff, finance]) {
      const res = await http
        .get(path + "?cooperativeId=" + other)
        .expect(200)
        .expect("Cache-Control", "no-store");
      expect(res.body).toEqual(expected);
    }
    await staff.http.post(path).send({ sellingPrice: "1.00", paid: true }).expect(404);
    await manage("tests", "suspend", staff.username);
    await staff.http.get(path).expect(401);
  } finally {
    await app.close();
    await database.$disconnect();
  }
}, 60000);
