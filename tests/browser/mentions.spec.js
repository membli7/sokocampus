import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

test("keyboard mention review preserves unread filtering and clears stale content", async ({
  page,
}, info) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const root = {
    id: "root",
    author: "classmate",
    topic: "Study",
    message: "Join our study group",
    createdAt: "2026-12-30T06:00:00Z",
  };
  const post = {
    ...root,
    id: "child",
    parentId: root.id,
    author: "peer",
    message: "@learner Can you bring your lab notes?",
  };
  let read = false,
    denied = false;
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      expect(req.headers()["x-csrf"]).toBe("fixture");
      expect(req.postDataJSON()).toEqual({
        action: read ? "unreadMention" : "readMention",
        key: expect.any(String),
        id: post.id,
      });
      if (denied) return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
      read = !read;
      return r.fulfill({ json: { id: post.id } });
    }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    const show = (items) => r.fulfill({ json: { items, next: null } });
    if (q.thread === root.id) return show([root, post]);
    if (!q.view) return show([]);
    expect(Object.keys(q)).toEqual(["view"]);
    return show(
      q.view === "mentions" || (q.view === "unreadMentions" && !read)
        ? [{ ...post, mentionRead: read }]
        : [],
    );
  });
  await page.goto("/campus#board");
  await expect(button("My mentions")).toBeEnabled();
  await button("My mentions").press("Enter");
  const heading = page.getByRole("heading", { name: "My mentions", exact: true });
  await expect(heading).toBeFocused();
  const unread = page.getByRole("checkbox", { name: "Unread only" });
  await unread.check();
  await expect(page.getByText("Unread", { exact: true })).toBeVisible();
  await expect(button("Report")).toBeEnabled();
  await expect(button("Block")).toBeEnabled();
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("mentions.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("View discussion").click();
  await expect(page.getByText(root.message)).toBeVisible();
  await expect(button("Mark as read")).toHaveCount(0);
  await button("Back to mentions").click();
  await expect(unread).toBeChecked();
  await expect(button("Mark as read")).toBeEnabled();
  await button("Mark as read").press("Enter");
  await expect(page.getByText(/No unread mentions/)).toBeVisible();
  await expect(heading).toBeFocused();
  await unread.uncheck();
  await button("Mark as unread").press("Enter");
  await expect(button("Mark as read")).toBeFocused();
  await expect(page.getByText("Mention marked as unread.")).toBeVisible();
  denied = true;
  await button("Mark as read").click();
  await expect(page.getByText(/requires verified campus membership/)).toBeVisible();
  await expect(page.getByText(post.message)).toHaveCount(0);
  await expect(unread).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    post.message,
  );
});

test("real buyer sessions publish public tags with private read state", async ({
  page,
  baseURL,
}) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, digest, token } = await import("@soko/db");
  async function student() {
    const raw = token(),
      username = "tag-" + token().slice(0, 12);
    await database.account.create({
      data: {
        username,
        passwordHash: "disabled",
        memberships: {
          create: {
            cooperative: { connect: { id: "campus" } },
            grants: { create: { role: "BUYER" } },
          },
        },
        sessions: { create: { digest: digest(raw), expiresAt: new Date(Date.now() + 300000) } },
      },
    });
    return { raw, username };
  }
  const author = await student(),
    reader = await student();
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function visit(who) {
    await page
      .context()
      .addCookies([
        { name: "soko", value: who.raw, url: new URL("/", baseURL).href, httpOnly: true },
      ]);
    await page.goto("/campus#board");
    await page.reload();
    await expect(page.getByLabel("Post as @" + who.username)).toBeEnabled();
  }
  await visit(author);
  const message = "Meet in the library, @" + reader.username + "?";
  await page.getByLabel("Post as @" + author.username).fill(message);
  await button("Publish post").click();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await visit(reader);
  await button("Unread activity").click();
  await expect(button("Mark mention as read")).toBeEnabled();
  const topics = page.getByLabel("Filter unread activity by topic");
  await topics.selectOption("Gigs");
  await expect(page.getByText(/No unread activity in Gigs/)).toBeVisible();
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);
  await topics.selectOption("Study");
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await button("Back to board").click();
  await button("My mentions").click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await button("Mark as read").click();
  await expect(button("Mark as unread")).toBeEnabled();
  await button("Back to board").click();
  await button("Unread activity").click();
  await expect(page.getByText(/No unread activity/)).toBeVisible();
  await visit(author);
  await button("My mentions").click();
  await expect(page.getByText(/No visible mentions/)).toBeVisible();
  await visit(reader);
  await button("My mentions").click();
  await expect(button("Mark as unread")).toBeEnabled();
  await page.getByLabel("Unread only").check();
  await expect(page.getByText(/No unread mentions/)).toBeVisible();
});
