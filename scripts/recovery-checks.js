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
    ["learner-a", "card", "0", marked ? "1" : "0", "0"],
    ["learner-a", "event", "2", "0", "0"],
    ["learner-a", "gig", "0", "0", marked ? "1" : "0"],
    ["learner-b", "card", "0", "0", "0"],
  ]);
}

// Compare only the expected fictional identifiers and flags. Never include
// response bodies, credentials or student content in a failed comparison.
export function checkLearnerViews(views, learner) {
  assert.ok(["learner-a", "learner-b"].includes(learner));
  const first = learner === "learner-a";
  const topics = views.activityTopics;
  assert.ok(
    Array.isArray(topics) &&
      topics.length === 1 &&
      topics[0]?.topic === "Events" &&
      topics[0].unreadCount === 1 &&
      Object.keys(topics[0]).length === 2,
    "Incorrect restored unread topics or extra private fields",
  );
  const courses = views.cardCourses;
  assert.ok(
    Array.isArray(courses) &&
      courses.length === 1 &&
      courses[0]?.courseCode === "CSC101" &&
      courses[0].savedCount === 1 &&
      courses[0].reviewCount === (first ? 1 : 0) &&
      Object.keys(courses[0]).length === 3,
    "Incorrect restored course counts or extra private fields",
  );
  const expected = {
    mentions: first ? ["gig"] : ["reply"],
    unreadMentions: first ? [] : ["reply"],
    activity: first ? ["event"] : ["reply"],
    appliedGigs: first ? ["gig"] : [],
    savedCards: ["card"],
    reviewCards: first ? ["card"] : [],
    eventUpdates: first ? ["event"] : [],
    replies: first ? [] : ["reply"],
    unreadReplies: [],
  };
  for (const [name, ids] of Object.entries(expected)) {
    const items = views[name];
    assert.ok(
      Array.isArray(items) && items.length === ids.length && items.every((p, i) => p.id === ids[i]),
      `Unexpected restored records in ${name}`,
    );
    for (const item of items) {
      if (item.id === "card") {
        assert.ok(
          item.needsReview === first && !("cardAnswer" in item),
          "Incorrect private practice state",
        );
      } else {
        assert.ok(!("needsReview" in item));
      }
      if (name === "mentions" || name === "unreadMentions") assert.ok(item.mentionRead === first);
      else assert.ok(!("mentionRead" in item));
      if (name === "activity") {
        assert.ok(
          item.pendingMention === !first &&
            item.pendingReply === false &&
            item.pendingEvent === first,
          "Incorrect unread activity after restore",
        );
      } else {
        assert.ok(!("pendingMention" in item || "pendingReply" in item || "pendingEvent" in item));
      }
      if (name === "appliedGigs") assert.ok(item.gigApplied === true && item.saved === true);
      else assert.ok(!("gigApplied" in item));
      if (name === "replies") assert.ok(item.replyRead === true && item.parentId === "event");
      else assert.ok(!("replyRead" in item));
      if (name === "eventUpdates") assert.ok(item.eventRevision === 3);
    }
  }
}
