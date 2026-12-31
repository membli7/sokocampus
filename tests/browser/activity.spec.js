import { test, expect } from "@playwright/test";

test("activity preserves individual alerts, focus and event versions across discussions", async ({
  page,
}, info) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const heading = page.getByRole("heading", { name: "Unread activity", exact: true });
  const root = {
    id: "root",
    topic: "Study",
    author: "learner",
    message: "First year maths revision",
    createdAt: "2026-12-30T08:00:00Z",
    mine: true,
  };
  const reply = {
    ...root,
    id: "reply",
    parentId: root.id,
    author: "classmate",
    message: "@learner Can we cover integration too?",
    mine: false,
    pendingMention: true,
    pendingReply: true,
    pendingEvent: false,
  };
  const event = {
    ...root,
    id: "event",
    author: "club",
    topic: "Events",
    message: "Robotics workshop",
    mine: false,
    saved: true,
    eventAt: "2027-01-15T08:00:00Z",
    eventRevision: 3,
    pendingEvent: true,
    pendingReply: false,
    pendingMention: false,
  };
  let denied = false;
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      expect(req.headers()["x-csrf"]).toBe("fixture");
      const action = reply.pendingMention
        ? "readMention"
        : reply.pendingReply
          ? "readReply"
          : "readEvent";
      const id = action === "readEvent" ? event.id : reply.id;
      expect(req.postDataJSON()).toEqual({
        action,
        id,
        key: expect.any(String),
        ...(action === "readEvent" ? { eventRevision: 3 } : {}),
      });
      if (denied) return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
      if (action === "readMention") reply.pendingMention = false;
      if (action === "readReply") reply.pendingReply = false;
      if (action === "readEvent") event.pendingEvent = false;
      return r.fulfill({ json: { id } });
    }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    const show = (items) => r.fulfill({ json: { items, next: null } });
    if (q.thread === root.id) return show([root, reply]);
    if (!q.view) return show([]);
    expect(q).toEqual({ view: "activity" });
    return show([reply, event].filter((p) => p.pendingMention || p.pendingReply || p.pendingEvent));
  });
  await page.goto("/campus#board");
  await expect(button("Unread activity")).toBeEnabled();
  await button("Unread activity").press("Enter");
  await expect(heading).toBeFocused();
  await expect(page.getByText(reply.message)).toHaveCount(1);
  const card = page.getByRole("article").filter({ hasText: reply.message });
  await expect(card.getByRole("button", { name: "Report", exact: true })).toBeEnabled();
  await expect(card.getByRole("button", { name: "Block", exact: true })).toBeEnabled();
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("activity.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.getByRole("button", { name: "View discussion" }).click();
  await expect(page.getByText(root.message)).toBeVisible();
  await expect(button("Mark reply as read")).toHaveCount(0);
  await button("Back to activity").click();
  await expect(button("Mark mention as read")).toBeEnabled();
  await button("Mark mention as read").press("Enter");
  await expect(button("Mark mention as read")).toHaveCount(0);
  await expect(button("Mark reply as read")).toBeEnabled();
  await expect(heading).toBeFocused();
  await button("Mark reply as read").press("Enter");
  await expect(card).toHaveCount(0);
  await button("Mark update as read").click();
  await expect(page.getByText(/No unread activity/)).toBeVisible();
  await expect(heading).toBeFocused();
  denied = true;
  event.pendingEvent = true;
  await button("Refresh").click();
  await button("Mark update as read").click();
  await expect(page.getByText(/requires verified campus membership/)).toBeVisible();
  await expect(page.getByText(event.message)).toHaveCount(0);
});

test("activity filters before paging and returns to the selected topic without changing board browsing", async ({
  page,
}, info) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const post = {
    id: "first",
    author: "peer",
    topic: "Study",
    message: "@learner Review the calculus examples",
    pendingMention: true,
    createdAt: "2026-12-20T07:00:00Z",
  };
  const older = {
    ...post,
    id: "older",
    message: "@learner Library practice group",
    createdAt: "2026-12-18T09:00:00Z",
  };
  const other = {
    ...post,
    id: "market",
    topic: "Exchange",
    message: "@learner Textbook available",
  };
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    expect(r.request().method()).toBe("GET");
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    const show = (items, next = null) => r.fulfill({ json: { items, next } });
    if (q.thread === older.id) return show([older]);
    if (!q.view) return show([]);
    expect(q.view).toBe("activity");
    if (!q.topic) return show([other]);
    if (q.topic === "Study") {
      if (q.cursor === post.id) return show([older]);
      return show([post], post.id);
    }
    expect(q.topic).toBe("Events");
    expect(q.cursor).toBeUndefined();
    return show([]);
  });
  await page.goto("/campus#board");
  const browse = page.getByLabel("Browse board");
  await browse.selectOption("Gigs");
  await button("Unread activity").click();
  const topics = page.getByLabel("Filter unread activity by topic");
  await expect(topics).toHaveValue("");
  await expect(page.getByText(other.message)).toBeVisible();
  const search = page.getByLabel("Search loaded posts");
  await search.fill("Textbook");
  await topics.focus();
  await topics.press("ArrowDown");
  await expect(topics).toHaveValue("Study");
  await expect(page.getByText(post.message)).toBeVisible();
  await expect(topics).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(page.getByText(other.message)).toHaveCount(0);
  await button("Load more").click();
  const item = page.getByRole("article").filter({ hasText: older.message });
  await expect(item).toBeVisible();
  await expect(page.getByText("Unread posts shown · 2")).toBeVisible();
  await page
    .locator("section")
    .filter({ has: topics })
    .last()
    .screenshot({ path: info.outputPath("topics.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await item.getByRole("button", { name: "View discussion" }).click();
  await button("Back to activity").click();
  await expect(topics).toHaveValue("Study");
  await expect(button("Load more")).toBeEnabled();
  await button("Load more").click();
  await expect(item).toBeVisible();
  await topics.selectOption("Events");
  await expect(page.getByText(/No unread activity in Events/)).toBeVisible();
  await expect(page.getByText(/caught up/)).toHaveCount(0);
  await expect(item).toHaveCount(0);
  await button("Back to board").click();
  await expect(browse).toHaveValue("Gigs");
  await button("Unread activity").click();
  await expect(topics).toHaveValue("");
  await expect(page.getByText(other.message)).toBeVisible();
});
