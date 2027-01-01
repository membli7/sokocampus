import { checkLedger, checkBookmarks, checkLearnerViews } from "../../scripts/recovery-checks.js";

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
    ["learner-a", "card", "0", "1", "0"],
    ["learner-a", "event", "2", "0", "0"],
    ["learner-a", "gig", "0", "0", "1"],
    ["learner-b", "card", "0", "0", "0"],
  ];
  checkBookmarks(marks, true);
  expect(() => checkBookmarks(marks, false)).toThrow();
  marks[2][4] = "0";
  expect(() => checkBookmarks(marks, true)).toThrow();
  marks[0][3] = "0";
  checkBookmarks(marks, false);
  marks[3][3] = "1";
  expect(() => checkBookmarks(marks, true)).toThrow();
  marks[3][3] = "0";
  marks[1][2] = "3";
  expect(() => checkBookmarks(marks, false)).toThrow();
});

test("recovered learner views reject swapped marks, missing updates and answer disclosure", () => {
  const a = {
    mentions: [{ id: "gig", mentionRead: true }],
    unreadMentions: [],
    activityTopics: [{ topic: "Events", unreadCount: 1 }],
    activity: [{ id: "event", pendingMention: false, pendingReply: false, pendingEvent: true }],
    appliedGigs: [{ id: "gig", gigApplied: true, saved: true }],
    cardCourses: [{ courseCode: "CSC101", savedCount: 1, reviewCount: 1 }],
    savedCards: [{ id: "card", needsReview: true }],
    reviewCards: [{ id: "card", needsReview: true }],
    eventUpdates: [{ id: "event", eventRevision: 3 }],
    replies: [],
    unreadReplies: [],
  };
  const b = {
    mentions: [{ id: "reply", mentionRead: false }],
    unreadMentions: [{ id: "reply", mentionRead: false }],
    activityTopics: [{ topic: "Events", unreadCount: 1 }],
    activity: [{ id: "reply", pendingMention: true, pendingReply: false, pendingEvent: false }],
    appliedGigs: [],
    cardCourses: [{ courseCode: "CSC101", savedCount: 1, reviewCount: 0 }],
    savedCards: [{ id: "card", needsReview: false }],
    reviewCards: [],
    eventUpdates: [],
    replies: [{ id: "reply", parentId: "event", replyRead: true }],
    unreadReplies: [],
  };
  checkLearnerViews(a, "learner-a");
  checkLearnerViews(b, "learner-b");
  expect(() => checkLearnerViews({ ...b, appliedGigs: a.appliedGigs }, "learner-b")).toThrow();
  for (const change of [
    b,
    { cardCourses: b.cardCourses },
    { cardCourses: [{ ...a.cardCourses[0], cardAnswer: "private fixture" }] },
    { cardCourses: [] },
    { activityTopics: [] },
    { activityTopics: [{ topic: "Events", unreadCount: 2 }] },
    { activityTopics: [{ topic: "Study", unreadCount: 1 }] },
    { activityTopics: [{ ...a.activityTopics[0], message: "private" }] },
    { activity: b.activity },
    { activity: [{ ...a.activity[0], pendingReply: true }] },
    { mentions: [{ ...a.mentions[0], pendingMention: true }] },
    { mentions: b.mentions },
    { mentions: [{ id: "gig", mentionRead: false }] },
    { unreadMentions: a.mentions },
    { appliedGigs: [{ ...a.appliedGigs[0], mentionRead: true }] },
    { appliedGigs: [] },
    { appliedGigs: [{ ...a.appliedGigs[0], gigApplied: false }] },
    { reviewCards: [] },
    { savedCards: b.savedCards },
    { eventUpdates: [] },
    { replies: b.replies },
    { reviewCards: [{ ...a.reviewCards[0], cardAnswer: "private fixture" }] },
    { eventUpdates: [{ ...a.eventUpdates[0], replyRead: false }] },
  ])
    expect(() => checkLearnerViews({ ...a, ...change }, "learner-a")).toThrow();
  expect(() => checkLearnerViews({ ...b, unreadMentions: [] }, "learner-b")).toThrow();
  expect(() => checkLearnerViews({ ...b, unreadReplies: b.replies }, "learner-b")).toThrow();
  expect(() =>
    checkLearnerViews({ ...b, replies: [{ ...b.replies[0], replyRead: false }] }, "learner-b"),
  ).toThrow();
});
