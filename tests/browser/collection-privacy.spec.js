import { test, expect } from "@playwright/test";

async function openQueue(page) {
  const attempts = [];
  const items = [1, 2].map((i) => ({
    orderId: "cafe0000-0000-4000-8000-00000000000" + i,
    lines: ["2 × Tomatoes · A / crate"],
    total: "700.00",
    state: "READY",
    started: true,
    ended: false,
    blocked: false,
    countId: null,
    waitSeconds: 60,
    startsAt: "2030-01-04T09:00:00Z",
    endsAt: "2030-01-04T09:30:00Z",
    arrivedAt: "2030-01-04T09:01:00Z",
  }));
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "clerk", roles: ["STAFF"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/shop/incoming*", (r) =>
    r.fulfill({ json: { items: [], next: null } }),
  );
  await page.route("**/api/v1/shop/queue*", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { items, next: null } });
    const { action, orderId, code } = r.request().postDataJSON();
    attempts.push({ action, orderId, digits: code?.length });
    return r.fulfill({ status: 409, json: { code: "INVALID_CODE" } });
  });
  await page.goto("/?view=Shop%20overview");
  await page.getByRole("button", { name: "Pickup queue" }).click();
  const queue = page.getByRole("region", { name: "Pickup queue" });
  const fields = queue.getByLabel("Collection code");
  await expect(fields).toHaveCount(2);
  return { queue, first: fields.first(), second: fields.last(), attempts, items };
}

// Keep even synthetic digits out of assertion messages and screenshots.
const lengthOf = (field) => field.evaluate((input) => input.value.length);

test("leaving the staff window erases complete or partial entries without a handover", async ({
  page,
}) => {
  const { first, attempts } = await openQueue(page);
  for (const event of ["blur", "visibilitychange", "pagehide"]) {
    await first.fill(event === "blur" ? "0".repeat(10) : "0".repeat(4));
    await page.evaluate(
      (name) => (name === "visibilitychange" ? document : window).dispatchEvent(new Event(name)),
      event,
    );
    expect(await lengthOf(first)).toBe(0);
  }
  expect(attempts).toHaveLength(0);
});

test("a code stays with one order and tabbing to confirm still works", async ({ page }, info) => {
  const { first, second, queue, attempts, items } = await openQueue(page);
  await first.fill("0".repeat(10));
  await second.focus();
  expect(await lengthOf(first)).toBe(0);
  const form = queue.getByRole("form", { name: "Collect order " + items[1].orderId });
  await second.fill("0".repeat(10));
  await second.press("Tab");
  await expect(form.getByRole("button", { name: "Confirm collection" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(queue.getByText(/Code does not match/)).toBeVisible();
  expect(await lengthOf(second)).toBe(0);
  expect(attempts).toEqual([{ action: "collect", orderId: items[1].orderId, digits: 10 }]);
  await first.fill("0".repeat(3));
  await first.press("Escape");
  expect(await lengthOf(first)).toBe(0);
  await second.fill("0".repeat(3));
  await form.getByRole("button", { name: "Clear code" }).press("Enter");
  await expect(second).toBeFocused();
  expect(await lengthOf(second)).toBe(0);
  expect(attempts).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await form.screenshot({ path: info.outputPath("cleared.png") });
});

test("an idle staff entry clears one minute after the last edit", async ({ page }) => {
  await page.clock.install();
  const { first, attempts, queue } = await openQueue(page);
  await first.fill("0".repeat(3));
  await page.clock.fastForward(40000);
  await first.fill("0".repeat(10));
  await page.clock.fastForward(30000);
  expect(await lengthOf(first)).toBe(10);
  await page.clock.fastForward(31000);
  expect(await lengthOf(first)).toBe(0);
  await expect(queue.getByText(/Code cleared after/)).toBeVisible();
  await first.press("Enter");
  expect(attempts).toHaveLength(0);
});

test("a delayed timer cannot let an expired entry reach checkout", async ({ page }) => {
  await page.clock.install();
  const { first, attempts, queue } = await openQueue(page);
  await first.fill("0".repeat(10));
  // Move wall time past the deadline without running the timeout callback.
  await page.clock.setSystemTime(await page.evaluate(() => Date.now() + 61000));
  expect(await lengthOf(first)).toBe(10);
  await first.press("Enter");
  await expect(queue.getByText(/Code cleared after/)).toBeVisible();
  expect(await lengthOf(first)).toBe(0);
  expect(attempts).toHaveLength(0);
});
