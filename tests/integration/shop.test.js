import "./environment.js";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { createApi } from "../support/api.js";
import { campus, database, manage, supplyFixture, token, incomingQuery, listIncoming, post, } from "@soko/db";
test("paid supplies are replay-safe, scoped, read-only and do not create inventory", async () => {
    process.env.WEB_PORT = "3100";
    const { app } = await createApi();

    const path = "/api/v1/shop/incoming", identity = "/api/v1/identity";
    const password = token();
    const prefix = "s-" + token().slice(0, 10);
    const where = { cooperativeId: campus };
    async function signed(role) {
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
        const buyer = await signed("BUYER"), staff = await signed("STAFF"), finance = await signed("TREASURER");
        await buyer.http.get(path).expect(403);
        await expect(supplyFixture(campus, staff.username, "test")).rejects.toThrow();
        const run = () => supplyFixture(campus, finance.username, "test");
        const [id, replay] = await Promise.all([run(), run()]);
        expect(id).toBe(replay);
        expect(await run()).toBe(id);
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
        const retry = () => supplyFixture(other, other, "test");
        const [otherLine, concurrent] = await Promise.all([retry(), retry()]);
        expect(concurrent).toBe(otherLine);
        expect(await retry()).toBe(otherLine);
        const scope = { cooperativeId: other };
        const lineKey = { cooperativeId_id: { ...scope, id: otherLine } };
        // Only change the disposable cooperative created by this test.
        const snapshot = async () => ({
            line: await database.purchaseLine.findUniqueOrThrow({ where: lineKey }),
            contribution: await database.contribution.findMany({ where: scope }),
            journal: await database.journal.findMany({ where: scope, orderBy: { id: "asc" } }),
            fund: await database.fund.findUniqueOrThrow({ where: scope }),
            audits: await database.identityAudit.count({ where: { subject: otherLine } }),
        });
        const fresh = await snapshot();
        expect(fresh.journal.map((j) => [j.source, j.amount.toFixed(2)])).toEqual(expect.arrayContaining([
            ["opening-001", "15000.00"],
            ["supply-001", "10000.00"],
        ]));
        expect(fresh.journal).toHaveLength(2);
        expect(fresh.audits).toBe(1);
        async function expectConflict() {
            const before = await snapshot();
            await expect(retry()).rejects.toThrow("SUPPLY_FIXTURE_CONFLICT");
            expect(await snapshot()).toEqual(before);
        }
        for (const data of [{ quantity: 39 }, { totalCost: "9999.99" }]) {
            await database.purchaseLine.update({ where: lineKey, data });
            await expectConflict();
            await database.purchaseLine.update({
                where: lineKey,
                data: { quantity: 40, totalCost: "10000.00" },
            });
        }
        await database.contribution.updateMany({ where: scope, data: { amount: "14999.99" } });
        await expectConflict();
        await database.contribution.updateMany({ where: scope, data: { amount: "15000.00" } });
        // Later fulfilment counters are not part of the original paid terms.
        await database.purchaseLine.update({ where: lineKey, data: { received: 3, refunded: 1 } });
        const progressed = await snapshot();
        expect(await retry()).toBe(otherLine);
        expect(await snapshot()).toEqual(progressed);
        await buyer.http.get(path + "?cursor=invalid").expect(403);
        await staff.http.get(path + "?cursor=invalid").expect(400);
        await staff.http.get(path + "?cursor=" + otherLine).expect(200, []);
        await staff.http.get(path + "?cursor=" + id).expect(200, []);
        await request(app.getHttpServer())
            .get("/api/v1/market?cooperativeId=" + other)
            .expect("Cache-Control", "no-store")
            .expect(200, []);
        await verifyPages(other, otherLine);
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
        const receiving = "/api/v1/shop/receiving";
        const receipt = {
            lineId: id,
            key: randomUUID(),
            reference: "incoming",
            operation: "receive",
            accepted: 38,
            rejected: 2,
            reason: "damaged",
        };
        const refund = {
            lineId: id,
            key: randomUUID(),
            reference: "supplier",
            operation: "refund",
            quantity: 2,
        };
        const origin = "http://127.0.0.1:3100";
        for (const { http } of [buyer, staff, finance]) {
            const profile = await http.get(identity);
            const submit = (body) => http.post(receiving).set("Origin", origin).set("X-CSRF", profile.body.csrf).send(body);
            await http.post(receiving).set("Origin", origin).send(receipt).expect(403);
            await http.post(receiving).set("X-CSRF", profile.body.csrf).send(receipt).expect(403);
            await submit(receipt).expect(http === staff.http ? 200 : 403);
            await submit(refund).expect(http === finance.http ? 200 : 403);
            await submit({ ...receipt, lineId: otherLine }).expect(http === staff.http ? 404 : 403);
            await submit({ ...receipt, amount: "0.10" }).expect(400);
            await submit({ ...receipt, reason: "" }).expect(400);
        }
        const products = "/api/v1/shop/products";
        const foreignProduct = await database.product.findFirstOrThrow({ where: scope });
        const campusProduct = await database.product.findFirstOrThrow({ where });
        await request(app.getHttpServer()).get(products).expect(401);
        await buyer.http.get(products).expect(403);
        await staff.http.get(products).expect(200, []);
        for (const { http } of [staff, finance, buyer]) {
            const profile = await http.get(identity);
            const command = (body) => http.post(products).set("Origin", origin).set("X-CSRF", profile.body.csrf).send(body);
            const counts = "/api/v1/shop/counts";
            await http.get(counts).expect(http === buyer.http ? 403 : 200);
            const write = (body) => http.post(counts).set("Origin", origin).set("X-CSRF", profile.body.csrf).send(body);
            const common = { batchId: randomUUID(), version: 0, key: randomUUID() };
            const record = {
                ...common,
                action: "count",
                expected: 40,
                observed: 39,
                spoiled: 0,
                reason: "Missing box",
            };
            await http.post(counts).set("Origin", origin).send(record).expect(403);
            await write(record).expect(http === staff.http ? 404 : 403);
            await write({ ...common, action: "approve", countId: randomUUID() }).expect(http === finance.http ? 404 : 403);
            await write({ ...record, cost: "10.00" }).expect(400);
            const base = { productId: foreignProduct.id, key: randomUUID(), version: 0 };
            const price = { ...base, action: "price", price: "350.00", published: true };
            const details = {
                ...base,
                action: "details",
                name: "Tomatoes",
                grade: "A",
                unit: "box",
                farm: "Mwangaza",
                photo: "",
            };
            await http.post(products).set("Origin", origin).send(price).expect(403);
            await command(details).expect(http === staff.http ? 404 : 403);
            await command(price).expect(http === finance.http ? 404 : 403);
            await command({ ...details, price: "10.00" }).expect(400);
            await command({ ...price, productId: campusProduct.id }).expect(http === finance.http ? 404 : 403);
        }
        await manage("tests", "suspend", staff.username);
        await staff.http.get(path).expect(401);
    }
    finally {
        await app.close();
        await database.$disconnect();
    }
}, 60000);
async function verifyPages(cooperativeId, otherLine) {
    const scope = { cooperativeId };
    const rollback = new Error("rollback page fixtures");
    await expect(database.$transaction(async (tx) => {
        const original = await tx.proposal.findFirstOrThrow({ where: scope });
        const actorId = original.treasurerId;
        const ids = [];
        // Sort ties by ID. Fully received and refunded records precede the first page.
        for (let i = 0; i < 23; i++) {
            const source = "page-" + i;
            const payment = await post(tx, {
                ...scope,
                actorId,
                source,
                key: source,
                command: source,
                kind: "purchase",
                amount: "1.00",
            });
            const proposal = await tx.proposal.create({
                data: {
                    ...scope,
                    treasurerId: actorId,
                    quoteId: original.quoteId,
                    quantity: 2,
                    totalCost: "1.00",
                    sellingPrice: "2.00",
                    threshold: 1,
                    eligibleCount: 1,
                    state: "PURCHASED",
                    publishedAt: original.publishedAt,
                    deadline: original.deadline,
                },
            });
            const purchase = await tx.purchase.create({
                data: { ...scope, proposalId: proposal.id, paidById: actorId, journalId: payment.id },
            });
            const id = "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
            await tx.purchaseLine.create({
                data: {
                    ...scope,
                    id,
                    createdAt: new Date("2020-01-01T00:00:00Z"),
                    purchaseId: purchase.id,
                    quantity: 2,
                    totalCost: "1.00",
                    received: i === 0 ? 2 : i % 2,
                    refunded: i === 1 ? 1 : 0,
                },
            });
            if (i >= 2)
                ids.push(id);
        }
        const load = listIncoming({
            session: async () => ({ id: actorId, cooperativeId, roles: ["TREASURER"] }),
            paidLines: (scope, cursor, take) => tx.$queryRaw(incomingQuery(scope, cursor, take)),
        });
        const first = await load("test");
        if (typeof first === "string" || !first.next)
            throw Error("Expected next page");
        expect(first.items.map((item) => item.id)).toEqual(ids.slice(0, 20));
        expect(first.next).toBe(ids[19]);
        await tx.purchaseLine.update({
            where: { cooperativeId_id: { ...scope, id: first.next } },
            data: { received: 2 },
        });
        const last = await load("test", first.next);
        if (typeof last === "string")
            throw Error(last);
        expect(last.next).toBeUndefined();
        expect(last.items.map((item) => item.id)).toEqual([ids[20], otherLine]);
        expect(last.items.map((item) => item.outstanding)).toEqual([2, 36]);
        for (const cursor of [undefined, first.next]) {
            const plan = await tx.$queryRaw(Prisma.sql `EXPLAIN FORMAT=TREE ${incomingQuery(cooperativeId, cursor, 21)}`);
            const tree = Object.values(plan[0] ?? {}).join("\n");
            expect(tree).toContain("Limit: 21");
            expect(tree).toContain("PurchaseLine_incoming_idx");
            expect(tree).not.toContain("Sort:");
        }
        throw rollback;
    }, { isolationLevel: "ReadCommitted", timeout: 20000 })).rejects.toBe(rollback);
}
