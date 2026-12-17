import "./environment";
import { randomUUID } from "node:crypto";
import {
  database,
  receiving,
  createReceivingTransaction,
  token,
  supplyFixture,
  type Goods,
} from "@soko/db";

afterAll(async () => {
  await database.$disconnect();
});
async function fixture() {
  const cooperativeId = token().slice(0, 28),
    scope = { cooperativeId };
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
  const transaction = createReceivingTransaction(async (raw) =>
    raw === "receive"
      ? { ...scope, id: staff.id, username: staff.username, roles: ["STAFF"] }
      : { ...scope, id: actor.id, username: actor.username, roles: ["TREASURER"] },
  );
  const run = receiving(transaction);
  const submit = (cmd: Goods) => run(cmd.operation, cmd);
  const receipt = (accepted: number, rejected = 0): Goods => ({
    operation: "receive",
    accepted,
    rejected,
    reason: "damaged",
    lineId,
    key: randomUUID(),
    reference: randomUUID(),
  });
  const refund = (quantity: number): Goods => ({
    operation: "refund",
    lineId,
    key: randomUUID(),
    reference: randomUUID(),
    quantity,
  });
  async function review(cmd: Goods) {
    const result = await submit(cmd);
    if (typeof result === "string") throw Error(result);
    return { ...cmd, confirmation: result.confirmation };
  }
  async function balances() {
    const fund = await database.fund.findUniqueOrThrow({ where: scope });
    return [fund.cash, fund.inventory, fund.advances].map((n) => n.toFixed(2));
  }
  return { scope, receipt, refund, review, submit, balances, transaction };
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
  const crash = receiving((raw, command, run) =>
    transaction(raw, command, async (actor, store) => {
      const result = await run(actor, store);
      if (typeof result === "string") throw Error(result);
      throw Error("simulated failure before commit");
    }),
  );
  await expect(crash("receive", cmd)).rejects.toThrow("simulated failure before commit");
  expect(await balances()).toEqual(["5000.00", "0.00", "10000.00"]);
  expect(await database.delivery.count({ where: scope })).toBe(0);
  expect(await database.stockMovement.count({ where: scope })).toBe(0);
  expect(await database.commandResult.count({ where: scope })).toBe(0);
  expect(await database.journal.count({ where: scope })).toBe(2);
  expect(await submit(cmd)).toMatchObject({ outstanding: 0, amount: "10000.00" });
});
