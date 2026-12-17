import "./environment.js";
import { randomUUID } from "node:crypto";
import { database, receiving, createReceivingTransaction, token, supplyFixture, stockWrites, countTransaction, batchViews, publishedStock, cents, } from "@soko/db";
afterAll(async () => {
    await database.$disconnect();
});
async function fixture() {
    const cooperativeId = token().slice(0, 28), scope = { cooperativeId };
    const actor = await database.account.create({
        data: {
            username: cooperativeId,
            passwordHash: "disabled",
            memberships: {
                create: {
                    cooperative: { create: { id: cooperativeId } },
                    grants: { create: [{ role: "TREASURER" }, { role: "STAFF" }] },
                },
            },
        },
    });
    const lineId = await supplyFixture(cooperativeId, actor.username, "tests");
    const staff = await database.account.create({
        data: {
            username: "s-" + cooperativeId,
            passwordHash: "disabled",
            memberships: { create: { cooperativeId, grants: { create: { role: "STAFF" } } } },
        },
    });
    const session = async (raw) => raw === "receive" || raw === "count"
        ? { ...scope, id: staff.id, username: staff.username, roles: ["STAFF"] }
        : { ...scope, id: actor.id, username: actor.username, roles: ["TREASURER"] };
    const transaction = createReceivingTransaction(session);
    const atomic = countTransaction(session);
    const change = stockWrites(atomic);
    const stock = (cmd) => change(cmd.action, cmd);
    const run = receiving(transaction);
    const submit = (cmd) => run(cmd.operation, cmd);
    const receipt = (accepted, rejected = 0) => ({
        operation: "receive",
        accepted,
        rejected,
        reason: "damaged",
        lineId,
        key: randomUUID(),
        reference: randomUUID(),
    });
    const refund = (quantity) => ({
        operation: "refund",
        lineId,
        key: randomUUID(),
        reference: randomUUID(),
        quantity,
    });
    async function review(cmd) {
        const result = await submit(cmd);
        if (typeof result === "string")
            throw Error(result);
        return { ...cmd, confirmation: result.confirmation };
    }
    async function balances() {
        const fund = await database.fund.findUniqueOrThrow({ where: scope });
        return [fund.cash, fund.inventory, fund.advances].map((n) => n.toFixed(2));
    }
    return {
        atomic,
        stock,
        actor,
        staff,
        scope,
        receipt,
        refund,
        review,
        submit,
        balances,
        transaction,
    };
}
test("partial and rejected-only deliveries, retry conflicts and replacement reconcile", async () => {
    const { scope, receipt, review, submit, balances } = await fixture();
    const where = scope;
    await expect(submit(await review(receipt(0, 2)))).resolves.toMatchObject({
        amount: "0.00",
        outstanding: 40,
    });
    expect(await database.batch.count({ where })).toBe(0);
    expect(await database.journal.count({ where })).toBe(2);
    const cmd = await review(receipt(38, 2));
    expect(await balances()).toEqual(["5000.00", "0.00", "10000.00"]);
    const [a, b] = await Promise.all([submit(cmd), submit(cmd)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ amount: "9500.00", advance: "500.00", outstanding: 2 });
    expect(await balances()).toEqual(["5000.00", "9500.00", "500.00"]);
    expect(await database.batch.findFirstOrThrow({ where })).toMatchObject({
        onHand: 38,
        reserved: 0,
    });
    expect(await submit({ ...cmd, reference: "changed" })).toBe("IDEMPOTENCY_CONFLICT");
    expect(await submit({ ...receipt(1), reference: cmd.reference })).toBe("DUPLICATE_REFERENCE");
    expect(await submit(receipt(3))).toBe("EXCEEDS_OUTSTANDING");
    expect(await submit(await review(receipt(2)))).toMatchObject({ outstanding: 0, advance: "0.00" });
    expect(await submit(cmd)).toEqual(a);
    expect(await balances()).toEqual(["5000.00", "10000.00", "0.00"]);
    expect(await database.stockMovement.count({ where })).toBe(2);
    expect(await database.journal.count({ where })).toBe(4);
    expect(await database.listing.count({ where })).toBe(0);
});
test("supplier refund closes only the missing advance and replays once", async () => {
    const { scope, receipt, refund, review, submit, balances } = await fixture();
    const stale = await review(refund(1));
    await submit(await review(receipt(38)));
    expect(await submit(stale)).toBe("REVIEW_CHANGED");
    const cmd = await review(refund(2));
    const result = await submit(cmd);
    expect(result).toMatchObject({ amount: "500.00", outstanding: 0 });
    expect(await submit(cmd)).toEqual(result);
    expect(await submit({ ...refund(2), reference: cmd.reference })).toBe("DUPLICATE_REFERENCE");
    expect(await submit(refund(1))).toBe("EXCEEDS_OUTSTANDING");
    expect(await balances()).toEqual(["5500.00", "9500.00", "0.00"]);
    expect(await database.supplierRefund.count({ where: scope })).toBe(1);
});
test("receipt and refund cannot both settle the last two boxes", async () => {
    const { receipt, refund, review, submit, balances } = await fixture();
    await submit(await review(receipt(38)));
    const commands = await Promise.all([review(receipt(2)), review(refund(2))]);
    const results = await Promise.all(commands.map(submit));
    expect(results.filter((x) => typeof x !== "string")).toHaveLength(1);
    expect(results).toContain("EXCEEDS_OUTSTANDING");
    expect([
        ["5500.00", "9500.00", "0.00"],
        ["5000.00", "10000.00", "0.00"],
    ]).toContainEqual(await balances());
});
test("a failure after writing the receipt rolls the entire transaction back", async () => {
    const { scope, receipt, review, submit, balances, transaction } = await fixture();
    const cmd = await review(receipt(40));
    const crash = receiving((raw, command, run) => transaction(raw, command, async (actor, store) => {
        const result = await run(actor, store);
        if (typeof result === "string")
            throw Error(result);
        throw Error("simulated failure before commit");
    }));
    await expect(crash("receive", cmd)).rejects.toThrow("simulated failure before commit");
    expect(await balances()).toEqual(["5000.00", "0.00", "10000.00"]);
    expect(await database.delivery.count({ where: scope })).toBe(0);
    expect(await database.stockMovement.count({ where: scope })).toBe(0);
    expect(await database.commandResult.count({ where: scope })).toBe(0);
    expect(await database.journal.count({ where: scope })).toBe(2);
    expect(await submit(cmd)).toMatchObject({ outstanding: 0, amount: "10000.00" });
});
test("surplus stays off sale until recount, then a one-box loss posts once and reconciles", async () => {
    const { scope, stock, actor, staff, receipt, review, submit, balances, atomic } = await fixture();
    const { cooperativeId } = scope;
    await submit(await review(receipt(40)));
    const { id: batchId } = await database.batch.findFirstOrThrow({ where: scope });
    const product = await database.product.findFirstOrThrow({ where: scope });
    await database.listing.create({
        data: {
            ...scope,
            productId: product.id,
            pricedById: actor.id,
            price: "350.00",
            published: true,
        },
    });
    const market = () => publishedStock(cooperativeId);
    expect(await market()).toMatchObject([{ available: 40 }]);
    const extra = {
        action: "count",
        key: randomUUID(),
        batchId,
        expected: 40,
        observed: 41,
        spoiled: 0,
        reason: "Extra box at shelf",
        version: 0,
    };
    const surplus = await stock(extra);
    if (typeof surplus === "string")
        throw Error(surplus);
    expect(await stock(extra)).toEqual(surplus);
    expect(await stock({ ...extra, observed: 40 })).toBe("IDEMPOTENCY_CONFLICT");
    expect(await stock({ ...extra, key: randomUUID() })).toBe("COUNT_CHANGED");
    expect(await market()).toEqual([]);
    expect(await balances()).toEqual(["5000.00", "10000.00", "0.00"]);
    const approval = {
        action: "approve",
        batchId,
        key: randomUUID(),
        version: 1,
        countId: surplus.countId,
    };
    expect(await stock(approval)).toBe("SURPLUS");
    expect(await stock({
        ...extra,
        version: 1,
        key: randomUUID(),
        observed: 40,
        reason: "Excluded empty carton",
    })).toMatchObject({ blocked: false });
    expect(await market()).toMatchObject([{ available: 40 }]);
    const count = await stock({
        ...extra,
        version: 2,
        key: randomUUID(),
        observed: 39,
        reason: "Missing box at second check",
    });
    if (typeof count === "string")
        throw Error(count);
    expect(await stock(approval)).toBe("COUNT_CHANGED");
    expect(await batchViews(cooperativeId)).toMatchObject([
        { blocked: true, onHand: 40, lossCost: "250.00", pending: { id: count.countId } },
    ]);
    const approve = { ...approval, key: randomUUID(), version: 3, countId: count.countId };
    const crash = stockWrites((raw, cmd, run) => atomic(raw, cmd, async (principal, store) => {
        await run(principal, store);
        throw Error("rollback loss");
    }));
    await expect(crash("approve", approve)).rejects.toThrow("rollback loss");
    expect(await market()).toEqual([]);
    expect(await database.stockLoss.count({ where: scope })).toBe(0);
    expect(await balances()).toEqual(["5000.00", "10000.00", "0.00"]);
    const [a, b] = await Promise.all([stock(approve), stock(approve)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ onHand: 39, units: 1, cost: "250.00", blocked: false });
    expect(await stock({ ...approve, key: randomUUID() })).toBe("COUNT_CHANGED");
    expect(await market()).toMatchObject([{ available: 39 }]);
    expect(await balances()).toEqual(["5000.00", "9750.00", "0.00"]);
    const losses = await database.stockLoss.findMany({
        where: scope,
        include: { journal: true, count: true },
    });
    expect(losses).toHaveLength(1);
    const loss = losses[0];
    if (!loss)
        throw Error("Missing loss");
    expect(loss).toMatchObject({
        treasurerId: actor.id,
        count: { staffId: staff.id },
        journal: { source: loss.id, debit: "inventoryLoss", credit: "inventory" },
    });
    expect(await database.stockMovement.findMany({ where: { ...scope, kind: "LOSS" } })).toMatchObject([{ lossId: loss.id, quantity: 1, batchId }]);
    const entries = await database.journal.findMany({ where: scope });
    const profit = entries.reduce((total, j) => total +
        (j.credit === "sales"
            ? 1n
            : ["inventoryLoss", "operatingExpense", "costOfGoodsSold"].includes(j.debit)
                ? -1n
                : 0n) *
            cents(j.amount.toFixed(2)), 0n);
    expect(profit).toBe(-25000n);
    expect(await database.stockCount.count({ where: { ...scope, resolvedAt: null } })).toBe(0);
});
test("counts stay scoped, reservations prevent loss and recount competes with approval", async () => {
    const { scope, receipt, review, submit, stock } = await fixture();
    const other = await fixture();
    await submit(await review(receipt(40)));
    const { id: batchId } = await database.batch.findFirstOrThrow({ where: scope });
    const where = { cooperativeId_id: { ...scope, id: batchId } };
    const command = {
        action: "count",
        batchId,
        key: randomUUID(),
        version: 0,
        expected: 40,
        observed: 40,
        spoiled: 1,
        reason: "Crushed box",
    };
    expect(await other.stock(command)).toBe("BATCH_NOT_FOUND");
    expect(await batchViews(other.scope.cooperativeId, batchId)).toEqual([]);
    // A synthetic reserved counter exercises the guard ahead of T05 checkout.
    await database.batch.update({ where, data: { reserved: 1 } });
    const count = await stock(command);
    if (typeof count === "string")
        throw Error(count);
    const approve = {
        action: "approve",
        batchId,
        key: randomUUID(),
        version: 1,
        countId: count.countId,
    };
    expect(await other.stock(approve)).toBe("BATCH_NOT_FOUND");
    expect(await stock(approve)).toBe("RESERVED");
    expect(await batchViews(scope.cooperativeId)).toMatchObject([
        { issue: "RESERVED", onHand: 40, blocked: true },
    ]);
    await database.batch.update({ where, data: { reserved: 0 } });
    const results = await Promise.all([
        stock(approve),
        stock({ ...command, version: 1, key: randomUUID(), spoiled: 0, reason: "Rechecked contents" }),
    ]);
    expect(results.filter((r) => r === "COUNT_CHANGED")).toHaveLength(1);
    const approved = typeof results[0] !== "string";
    expect(await database.batch.findUniqueOrThrow({ where })).toMatchObject({
        onHand: approved ? 39 : 40,
        blocked: false,
        countVersion: 2,
    });
    expect(await database.stockLoss.count({ where: scope })).toBe(approved ? 1 : 0);
});
