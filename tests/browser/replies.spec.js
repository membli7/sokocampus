import { test, expect } from "@playwright/test";

test("students can search replies by original post, open a discussion and return to a fresh list", async ({
  page,
}, info) => {
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const title = "Replies to my posts";
  const root = {
    id: "first",
    topic: "Study",
    message: "Could we revise statistics at the library?",
    mine: true,
    author: "learner",
    createdAt: "2026-12-12T10:00:00Z",
  };
  const reply = {
    ...root,
    id: "response",
    parentId: root.id,
    mine: false,
    author: "peer",
    message: "I can join at noon.",
  };
  const earlier = {
    ...reply,
    id: "older",
    parentId: "second",
    topic: "Gigs",
    message: "I can help.",
    rootPreview: "Tutor needed",
    listingClosedAt: root.createdAt,
  };
  let empty = false,
    restricted = false;
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({
      json: { username: "learner", roles: ["BUYER"], csrf: "fixture", deviceScope: "a".repeat(64) },
    }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    if (q.thread === root.id) return r.fulfill({ json: { items: [root, reply], next: null } });
    if (q.view === "replies") {
      if (restricted)
        return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
      if (q.cursor === reply.id) return r.fulfill({ json: { items: [earlier], next: null } });
      if (!empty)
        return r.fulfill({
          json: { items: [{ ...reply, rootPreview: root.message }], next: reply.id },
        });
    }
    return r.fulfill({ json: { items: [], next: null } });
  });
  await page.goto("/campus#board");
  await expect(button(title)).toBeEnabled();
  await button(title).press("Enter");
  const heading = page.getByRole("heading", { name: title, exact: true });
  await expect(heading).toBeFocused();
  await button("Load more").click();
  await expect(page.getByText("Replies shown · 2")).toBeVisible();
  await expect(page.getByText(/Listing closed/)).toBeVisible();
  await expect(button("Reply publicly")).toHaveCount(0);
  await expect(page.locator("blockquote").first()).toContainText(root.message);
  await expect(page.locator("section").filter({ has: heading }).last()).toBeVisible();
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("replies.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    root.message,
  );
  await page.getByLabel("Search loaded posts").fill("statistics");
  await expect(page.getByText(earlier.message)).toHaveCount(0);
  await button("View discussion").click();
  await expect(page.getByText(reply.message)).toBeVisible();
  await expect(button("Reply publicly").last()).toBeEnabled();
  empty = true;
  await button("Back to replies").click();
  await expect(heading).toBeFocused();
  await expect(page.getByText(/No visible replies/)).toBeVisible();
  await expect(page.getByText(reply.message)).toHaveCount(0);
  empty = false;
  await button("Refresh").click();
  await expect(page.getByText(reply.message)).toBeVisible();
  restricted = true;
  await button("Load more").click();
  await expect(page.getByText(/requires verified campus membership/)).toBeVisible();
  await expect(page.locator("blockquote")).toHaveCount(0);
  await expect(page.getByText(reply.message)).toHaveCount(0);
});

test("staff without a student role do not see a personal replies button", async ({ page }) => {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "moderator", roles: ["STAFF"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => r.fulfill({ json: { items: [], next: null } }));
  await page.goto("/campus#board");
  await expect(page.getByRole("button", { name: "Review reports" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Replies to my posts" })).toHaveCount(0);
});

test("private marks survive navigation, support keyboard undo and clear inaccessible replies", async ({
  page,
}, info) => {
  let read = false,
    denied = false;
  const reply = {
    id: "reply",
    parentId: "root",
    topic: "Gigs",
    author: "classmate",
    message: "Can I tutor on Friday?",
    rootPreview: "Looking for a maths tutor",
    createdAt: "2026-12-21T13:00:00Z",
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({
      json: { username: "learner", roles: ["BUYER"], csrf: "fixture", deviceScope: "b".repeat(64) },
    }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body).toEqual({
        key: expect.any(String),
        id: reply.id,
        action: read ? "unreadReply" : "readReply",
      });
      expect(req.headers()["x-csrf"]).toBe("fixture");
      if (denied) return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
      read = !read;
      return r.fulfill({ json: { id: reply.id } });
    }
    const q = new URL(req.url()).searchParams;
    const view = q.get("view");
    const show = view === "replies" || (view === "unreadReplies" && !read);
    return r.fulfill({ json: { items: show ? [{ ...reply, replyRead: read }] : [], next: null } });
  });
  await page.goto("/campus#board");
  await button("Replies to my posts").click();
  const only = page.getByRole("checkbox", { name: "Unread only" });
  await only.check();
  await expect(page.getByText("Unread", { exact: true })).toBeVisible();
  await expect(button("Mark as read")).toBeEnabled();
  await page.screenshot({ path: info.outputPath("unread.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("View discussion").click();
  await button("Back to replies").click();
  await expect(only).toBeChecked();
  await button("Mark as read").press("Enter");
  await expect(page.getByText(/No unread replies/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Replies to my posts" })).toBeFocused();
  await only.uncheck();
  await button("Mark as unread").press("Enter");
  await expect(button("Mark as read")).toBeFocused();
  await expect(page.getByText("Reply marked as unread.")).toBeVisible();
  denied = true;
  await button("Mark as read").click();
  await expect(page.getByText(/requires verified campus membership/)).toBeVisible();
  await expect(page.getByText(reply.message)).toHaveCount(0);
  await expect(only).toHaveCount(0);
});
