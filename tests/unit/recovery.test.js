import { checkLedger, checkBookmarks } from "../../scripts/recovery-checks.js";

const journal = [
  ["capital", "cash", "memberCapital", "15000.00"],
  ["purchase", "advances", "cash", "10000.00"],
  ["receive", "inventory", "advances", "10000.00"],
  ["deposit", "cash", "deposits", "10500.00"],
  ["sale", "deposits", "sales", "10500.00"],
  ["cost", "costOfGoodsSold", "inventory", "7500.00"],
  ["expense", "operatingExpense", "cash", "500.00"],
];
const fund = ["15000.00", "0.00", "2500.00", "0.00"];

test("recovery reconciles A–E independently of database row order", () => {
  checkLedger([...journal].reverse(), fund);
  expect(() => checkLedger(journal.slice(1), fund)).toThrow();
  expect(() => checkLedger([...journal, journal[0]], fund)).toThrow();
  expect(() => checkLedger(journal, ["15000.01", ...fund.slice(1)])).toThrow();
});
test("recovery rejects wrong accounts or offsetting errors even with the right closing balance", () => {
  const changed = structuredClone(journal);
  changed[3][3] = changed[4][3] = "10499.99";
  changed[6][3] = "499.99";
  expect(() => checkLedger(changed, fund)).toThrow();
  expect(() =>
    checkLedger([["capital", "cash", "sales", "15000.00"], ...journal.slice(1)], fund),
  ).toThrow();
});
test("a restore must preserve mark ownership and unread event state", () => {
  const marks = [
    ["learner-a", "card", "0", "1"],
    ["learner-a", "event", "2", "0"],
    ["learner-b", "card", "0", "0"],
  ];
  checkBookmarks(marks, true);
  expect(() => checkBookmarks(marks, false)).toThrow();
  marks[0][3] = "0";
  checkBookmarks(marks, false);
  marks[2][3] = "1";
  expect(() => checkBookmarks(marks, true)).toThrow();
  marks[2][3] = "0";
  marks[1][2] = "3";
  expect(() => checkBookmarks(marks, false)).toThrow();
});
