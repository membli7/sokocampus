import { test, expect } from "@playwright/test";

test("authors can manage posts by topic without losing their board filter", async ({
  page,
}, info) => {
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const listing = {
    id: "one",
    author: "student",
    mine: true,
    topic: "Exchange",
    message: "Second-hand engineering textbooks",
    createdAt: "2026-12-10T12:00:00Z",
  };
  const reply = { ...listing, id: "two", parentId: "root", message: "Can we meet in the library?" };
  const root = {
    ...listing,
    id: "root",
    mine: false,
    author: "peer",
    message: "Looking for a calculus textbook",
  };
  let withdrawn = false;
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    if (req.method() === "POST") {
      expect(req.postDataJSON()).toEqual({
        action: "withdraw",
        id: reply.id,
        key: expect.any(String),
      });
      withdrawn = true;
      return r.fulfill({ json: { id: reply.id } });
    }
    const show = (items, next = null) => r.fulfill({ json: { items, next } });
    if (q.thread === "root") return show([root, reply]);
    if (q.view !== "mine" || q.topic === "Events") return show([]);
    if (!q.topic) return show([listing]);
    expect(q.topic).toBe("Exchange");
    if (q.cursor === listing.id) return show([reply]);
    if (withdrawn) return show([listing]);
    return show([listing], listing.id);
  });
  await page.goto("/campus#board");
  const browse = page.getByLabel("Browse board");
  await browse.selectOption("Gigs");
  await expect(button("My posts")).toBeEnabled();
  await button("My posts").press("Enter");
  const heading = page.getByRole("heading", { name: "My posts", exact: true });
  await expect(heading).toBeFocused();
  const topics = page.getByLabel("Filter my posts by topic");
  await expect(topics).toHaveValue("");
  await topics.selectOption("Events");
  await expect(page.getByText("No visible posts or replies in Events.")).toBeVisible();
  await topics.selectOption("Exchange");
  await button("Load more").click();
  await expect(page.getByText("Your posts and replies · 2")).toBeVisible();
  const item = page.locator("article").filter({ hasText: reply.message });
  await expect(button("Close listing", item)).toHaveCount(0);
  await expect(button("Close listing")).toBeEnabled();
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("mine.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("View discussion", item).click();
  await expect(page.getByText(root.message)).toBeVisible();
  await button("Back to my posts").click();
  await expect(heading).toBeFocused();
  await expect(topics).toHaveValue("Exchange");
  await button("Load more").click();
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("discussion will disappear");
    await d.dismiss();
  });
  await button("Withdraw", page.locator("article").filter({ hasText: listing.message })).click();
  expect(withdrawn).toBe(false);
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("clear this reply");
    await d.accept();
  });
  await button("Withdraw", item).click();
  await expect(page.getByText("Withdrawn", { exact: true })).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(item).toHaveCount(0);
  await expect(page.getByText(listing.message)).toBeVisible();
  await button("Back to board").click();
  await expect(browse).toHaveValue("Gigs");
});

test("lost verification clears personal history and staff-only sessions have no shortcut", async ({
  page,
}) => {
  let allowed = true;
  const roles = ["BUYER", "STAFF"];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "staff", roles, csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const mine = new URL(r.request().url()).searchParams.get("view") === "mine";
    if (mine && !allowed)
      return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
    return r.fulfill({
      json: {
        items: mine
          ? [
              {
                id: "a",
                author: "staff",
                mine: true,
                topic: "Study",
                message: "Revision group",
                createdAt: "2026-12-01T08:00:00Z",
              },
            ]
          : [],
        next: null,
      },
    });
  });
  await page.goto("/campus#board");
  const shortcut = page.getByRole("button", { name: "My posts", exact: true });
  await shortcut.click();
  await expect(page.getByText("Revision group")).toBeVisible();
  allowed = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText(/requires verified campus membership/)).toBeVisible();
  await expect(page.getByText("Revision group")).toHaveCount(0);
  roles.shift();
  await page.reload();
  await expect(page.getByRole("button", { name: "Review reports" })).toBeVisible();
  await expect(shortcut).toHaveCount(0);
});
