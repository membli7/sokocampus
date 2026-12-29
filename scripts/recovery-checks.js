import assert from "node:assert/strict";
import { cents, decimal, posting } from "../packages/db/domain/posting.js";

// Replay the isolated market fixture in business order. Several journal rows
// can share a millisecond, so a timestamp alone cannot order these postings.
const checkpoints = [
  // kind, cash, advances, inventory, deposits (whole KSh in this fixture)
  ["capital", 15000, 0, 0, 0],
  ["purchase", 5000, 10000, 0, 0],
  ["receive", 5000, 0, 10000, 0],
  ["deposit", 15500, 0, 10000, 10500],
  ["sale", 15500, 0, 10000, 0],
  ["cost", 15500, 0, 2500, 0],
  ["expense", 15000, 0, 2500, 0],
];

export function checkLedger(rows, fund) {
  assert.equal(rows.length, checkpoints.length);
  let balance = { cash: 0n, advances: 0n, inventory: 0n, deposits: 0n };
  const amounts = new Map();
  for (const [kind, ...expected] of checkpoints) {
    const entry = rows.find(([name]) => name === kind);
    assert.ok(entry, `Missing journal entry for ${kind}`);
    const [, debit, credit, amount] = entry;
    const result = posting(balance, kind, amount, amount);
    assert.deepEqual([debit, credit], [result.debit, result.credit]);
    balance = result.next;
    amounts.set(kind, cents(amount));
    assert.deepEqual(
      [balance.cash, balance.advances, balance.inventory, balance.deposits],
      expected.map((value) => BigInt(value) * 100n),
      kind,
    );
  }
  const profit = amounts.get("sale") - amounts.get("cost") - amounts.get("expense");
  assert.equal(decimal(profit), "2500.00");
  assert.equal(balance.cash + balance.inventory, amounts.get("capital") + profit);
  assert.deepEqual(
    fund,
    [balance.cash, balance.advances, balance.inventory, balance.deposits].map(decimal),
  );
}

export function checkBookmarks(rows, marked) {
  // Include an unread event and two learners saving the same study card.
  assert.deepEqual(rows, [
    ["learner-a", "card", "0", marked ? "1" : "0"],
    ["learner-a", "event", "2", "0"],
    ["learner-b", "card", "0", "0"],
  ]);
}
