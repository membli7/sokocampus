import { test, expect } from "@playwright/test";

const orderId = "fecc0492-74f1-41c9-9393-13c3c378053d";
const receipt = {
  orderId,
  receiptId: "73fd536b-06bb-4287-95ca-932144be9eb8",
  state: "READY",
  createdAt: "2026-12-27T05:25:00Z",
  paidAt: "2026-12-27T05:26:00Z",
  startsAt: "2026-12-27T07:00:00Z",
  endsAt: "2026-12-27T08:00:00Z",
  total: "350.00",
  reference: "SIM-TEST",
  items: [],
  codeAvailable: true,
  pickupPaused: false,
  code: null,
};

async function open(page, reveal) {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/orders*", (r) =>
    r.fulfill({ json: { items: [receipt], next: null } }),
  );
  await page.route("**/api/v1/receipt*", (r) => {
    const q = new URL(r.request().url()).searchParams;
    expect(q.get("orderId")).toBe(orderId);
    if (!q.has("reveal")) return r.fulfill({ json: receipt });
    expect(q.getAll("reveal")).toEqual(["1"]);
    return reveal(r);
  });
  await page.goto("/?view=My%20orders&order=" + orderId);
  const show = page.getByRole("button", { name: "Show collection code" });
  await expect(show).toBeVisible();
  return { show, code: page.getByLabel("Private collection code") };
}

test("collection code needs a new request after timeout, tab change or lost access", async ({
  page,
}, info) => {
  await page.clock.install();
  let requests = 0;
  const { show, code } = await open(page, (r) => {
    requests++;
    if (requests === 3) return r.fulfill({ status: 401, json: { code: "SIGN_IN" } });
    return r.fulfill({ json: { ...receipt, code: "0000000000" } });
  });
  expect(requests).toBe(0);
  await show.press("Enter");
  await expect(code).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(code).toHaveCount(0);
  await show.click();
  await expect(code).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(code).toHaveCount(0);
  await show.click();
  await expect(page.getByText(/Code unavailable/)).toBeVisible();
  expect(requests).toBe(3);
  await expect(code).toHaveCount(0);
  await page.locator(".order-history").screenshot({ path: info.outputPath("receipt-retry.png") });
});

test("leaving during a reveal discards the response and a stock pause overrides ready", async ({
  page,
}, info) => {
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  let requests = 0;
  const { show, code } = await open(page, async (r) => {
    if (++requests === 1) {
      await delayed;
      return r.fulfill({ json: { ...receipt, code: "0000000000" } });
    }
    return r.fulfill({ json: { ...receipt, codeAvailable: false, pickupPaused: true } });
  });
  await show.click();
  await expect.poll(() => requests).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(show).toBeVisible();
  release();
  await show.click();
  await expect(page.getByText(/Pickup paused while/)).toBeVisible();
  await expect(code).toHaveCount(0);
  await expect(show).toHaveCount(0);
  await expect(page.getByText("Ready for pickup")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator(".order-history").screenshot({ path: info.outputPath("receipt-paused.png") });
});

test("moving to a second window hides the collection code until explicitly requested again", async ({
  page,
}) => {
  let reveals = 0;
  const { show, code } = await open(page, (r) => {
    reveals++;
    return r.fulfill({ json: { ...receipt, code: "0000000000" } });
  });
  await show.click();
  await expect(code).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(code).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(show).toBeVisible();
  expect(reveals).toBe(1);
  await show.press("Enter");
  await expect(code).toBeVisible();
  expect(reveals).toBe(2);
});
