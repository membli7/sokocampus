import "./environment.js";
import { database, post, token } from "@soko/db";
afterAll(async () => {
    await database.$disconnect();
});
test("concurrent retries and competing purchases share one locked balance", async () => {
    const cooperativeId = token().slice(0, 32);
    const { id: actorId } = await database.account.create({
        data: {
            username: "t-" + cooperativeId,
            passwordHash: "disabled",
            memberships: {
                create: {
                    cooperative: { create: { id: cooperativeId } },
                    grants: { create: { role: "TREASURER" } },
                },
            },
        },
    });
    const capital = {
        cooperativeId,
        actorId,
        source: "receipt",
        kind: "capital",
        amount: "15000.00",
        key: "fund",
        command: "contribution",
    };
    function apply(event) {
        return database.$transaction((tx) => post(tx, event), { isolationLevel: "ReadCommitted" });
    }
    const [a, b] = await Promise.all([apply(capital), apply(capital)]);
    expect(a.id).toBe(b.id);
    await expect(apply({ ...capital, amount: "1.00" })).rejects.toThrow("IDEMPOTENCY_CONFLICT");
    await expect(apply({ ...capital, key: "another" })).rejects.toMatchObject({ code: "P2002" });
    await expect(database.$transaction(async (tx) => {
        await post(tx, { ...capital, source: "rollback", key: "rollback" });
        throw Error("ROLLBACK");
    })).rejects.toThrow("ROLLBACK");
    const results = await Promise.allSettled(["first", "second"].map((key) => apply({ ...capital, key, source: key, kind: "purchase", amount: "10000.00" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
        reason: { message: "INSUFFICIENT_FUNDS" },
    });
    const fund = await database.fund.findUniqueOrThrow({ where: { cooperativeId } });
    expect(fund.cash.toFixed(2)).toBe("5000.00");
    expect(fund.advances.toFixed(2)).toBe("10000.00");
    expect(await database.journal.count({ where: { cooperativeId } })).toBe(2);
});
