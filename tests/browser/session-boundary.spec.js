import { test, expect } from "@playwright/test";

const student = { username: "learner", roles: ["BUYER"], csrf: "fixture" };
const guest = { roles: [], csrf: "guest" };
const post = "Library at noon?";
const changed = (page) => page.getByRole("heading", { name: "Your session changed" });

async function board(page, profile) {
  await page.route("**/api/v1/identity", profile);
  await page.route("**/api/v1/board*", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            author: "peer",
            message: post,
            topic: "Study",
            mine: false,
            id: "one",
            createdAt: "2026-12-22T09:00:00Z",
          },
        ],
        next: null,
      },
    }),
  );
  await page.goto("/campus#board");
  await expect(page.getByText(post, { exact: true })).toBeVisible();
}

for (const fallback of [false, true]) {
  test(
    "signing out elsewhere clears board data and drafts via " + (fallback ? "storage" : "channel"),
    async ({ page, context }, info) => {
      if (fallback)
        await context.addInitScript(() =>
          Object.defineProperty(window, "BroadcastChannel", { value: undefined }),
        );
      let signed = true;
      const profile = (r) => r.fulfill({ json: signed ? student : guest });
      await board(page, profile);
      await page.getByRole("button", { name: "Reply publicly" }).click();
      await page.locator("textarea").fill("Unsaved reply");
      const other = await context.newPage();
      await other.route("**/api/v1/identity", (r) => {
        if (r.request().method() === "GET") return profile(r);
        expect(r.request().postDataJSON()).toEqual({ action: "logout" });
        signed = false;
        return r.fulfill({ json: { ok: true } });
      });
      await other.route("**/api/v1/orders*", (r) => r.fulfill({ json: { items: [], next: null } }));
      await other.goto("/?view=My%20orders");
      await other.getByText("Account", { exact: true }).click();
      await other.getByRole("button", { name: "Sign out" }).click();
      await expect(other.getByRole("status").filter({ hasText: "Signed out." })).toBeVisible();
      await expect(changed(page)).toBeFocused();
      await expect(page.getByText(post, { exact: true })).toHaveCount(0);
      await expect(page.locator("textarea")).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem("soko.session.changed"))).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (!fallback) await page.screenshot({ path: info.outputPath("session-change.png") });
      await page.getByRole("button", { name: "Reload this tab" }).press("Enter");
      await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      await expect(page.getByText(post, { exact: true })).toHaveCount(0);
    },
  );
}

test("returning with no connection hides a draft until the original session is verified", async ({
  page,
}, info) => {
  let calls = 0;
  await board(page, (r) => (++calls === 2 ? r.abort() : r.fulfill({ json: student })));
  await page.getByRole("button", { name: "Reply publicly" }).click();
  await page.locator("textarea").fill("A draft to finish");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "Could not verify your session" })).toBeFocused();
  await expect(page.getByText(post, { exact: true })).toBeHidden();
  await expect(page.locator("textarea")).toBeHidden();
  await page.screenshot({ path: info.outputPath("retry.png") });
  await page.getByRole("button", { name: "Retry session check" }).press("Enter");
  await expect(page.locator("textarea")).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue("A draft to finish");
  await expect(page.locator("textarea")).toBeFocused();
  expect(calls).toBe(3);
});

test("restored pages reject changed roles even when the account name is unchanged", async ({
  page,
}) => {
  let calls = 0;
  await board(page, (r) =>
    r.fulfill({ json: ++calls === 1 ? student : { ...student, roles: [] } }),
  );
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expect(changed(page)).toBeVisible();
  await expect(page.getByText(post, { exact: true })).toHaveCount(0);
});

test("an old session response cannot reopen a locked tab", async ({ page }) => {
  let release;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await board(page, async (r) => {
    if (++calls === 2) await wait;
    return r.fulfill({ json: student });
  });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => calls).toBe(2);
  await expect(page.getByText(post, { exact: true })).toBeHidden();
  await page.evaluate(() => {
    const bus = new BroadcastChannel("soko.session.changed");
    bus.postMessage("changed");
    bus.close();
  });
  await expect(changed(page)).toBeVisible();
  release();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect(changed(page)).toBeVisible();
});

test("a new session for the same student cannot inherit an open reply", async ({ page }) => {
  let calls = 0;
  await board(page, (r) =>
    r.fulfill({ json: ++calls === 1 ? student : { ...student, csrf: "new-fixture" } }),
  );
  await page.getByRole("button", { name: "Reply publicly" }).click();
  await page.locator("textarea").fill("Private draft");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(changed(page)).toBeVisible();
  await expect(page.locator("textarea")).toHaveCount(0);
});

test("window focus alone checks access before restoring a reply and its keyboard focus", async ({
  page,
}) => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await board(page, async (r) => {
    if (++calls === 2) await pending;
    return r.fulfill({ json: student });
  });
  await page.getByRole("button", { name: "Reply publicly" }).click();
  const draft = page.locator("textarea");
  await draft.fill("Not ready to post");
  expect(calls).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  try {
    await expect(page.getByRole("heading", { name: "Checking your session…" })).toBeVisible();
    await expect(draft).toBeHidden();
    await expect(page.getByText(post, { exact: true })).toBeHidden();
  } finally {
    release();
  }
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("Not ready to post");
  expect(calls).toBe(2);
});

test("a later window return replaces a pending check and clears the old student's courses", async ({
  page,
}) => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route("**/api/v1/identity", async (r) => {
    const attempt = ++calls;
    if (attempt === 2) await pending;
    return r.fulfill({ json: attempt < 3 ? student : { ...student, username: "another" } });
  });
  await page.route("**/api/v1/board*", (r) =>
    r.fulfill({ json: { items: [{ courseCode: "CSC101", savedCount: 3, reviewCount: 1 }] } }),
  );
  await page.goto("/campus#study");
  await page.getByRole("button", { name: "Show my courses" }).click();
  const course = page.getByText("CSC101", { exact: true });
  await expect(course).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => calls).toBe(2);
  await expect(course).toBeHidden();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  try {
    await expect(changed(page)).toBeFocused();
  } finally {
    release();
  }
  await expect(course).toHaveCount(0);
  await expect(changed(page)).toBeVisible();
});
