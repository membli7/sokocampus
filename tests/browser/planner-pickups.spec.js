import { test, expect } from "@playwright/test";

test.use({ timezoneId: "America/Los_Angeles" });
const pickup = {
  startsAt: "2030-01-04T07:00:00Z",
  endsAt: "2030-01-04T08:00:00Z",
  state: "READY",
  arrived: false,
};

async function visit(page, respond) {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/pickups*", (r) => {
    const request = r.request();
    expect(request.method()).toBe("GET");
    expect(request.postData()).toBeNull();
    expect(new URL(request.url()).search).toBe("");
    return respond(r);
  });
  await page.goto("/campus#planner");
  const region = page.getByRole("region", { name: "Market pickups" });
  await expect(region).toBeVisible();
  return region;
}

test("a buyer checks pickup overlaps on device and hides the schedule", async ({ page }, info) => {
  await page.clock.install();
  let calls = 0;
  const region = await visit(page, (r) => {
    calls++;
    return r.fulfill({ json: { items: [pickup], more: false } });
  });
  await page.getByPlaceholder("e.g. Submit database assignment").fill("Physics lab");
  await page.locator("input[name=when]").fill("2030-01-04T10:30");
  await page.getByRole("button", { name: "Add to planner" }).click();
  await page.getByLabel("Save on this device").check();
  const stored = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  const before = await stored();
  expect(calls).toBe(0);
  const check = region.getByText("Check my pickups");
  await check.press("Enter");
  await expect(region.getByText("10:30 · Physics lab")).toBeVisible();
  await expect(region.getByText("Ready for pickup")).toBeVisible();
  await expect(region.getByText(/10:00.*11:00/)).toBeVisible();
  expect(await stored()).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await region.screenshot({ path: info.outputPath("pickups.png") });
  await page.getByRole("checkbox", { name: "Physics lab" }).check();
  await expect(region.getByText("Starts during pickup")).toHaveCount(0);
  expect(calls).toBe(1);
  await region.getByText("Hide pickups").click();
  await expect(check).toBeFocused();
  await check.click();
  await expect(region.getByText("Ready for pickup")).toBeVisible();
  await page.clock.fastForward(121000);
  await expect(region.locator("article")).toHaveCount(0);
});

test("refresh replaces paused pickups and drops stale results after lost access", async ({
  page,
}) => {
  let calls = 0;
  const region = await visit(page, (r) => {
    if (++calls === 1)
      return r.fulfill({ json: { items: [{ ...pickup, state: "PAUSED" }], more: true } });
    if (calls === 2) return r.fulfill({ status: 401, json: { code: "SIGN_IN" } });
    return r.fulfill({ json: { items: [], more: false } });
  });
  await region.getByText("Check my pickups").click();
  await expect(region.getByText(/Pickup paused/)).toBeVisible();
  await expect(region.getByText(/first 20/)).toBeVisible();
  await region.getByText("Refresh pickups").click();
  await expect(region.getByText(/Sign in with a buyer/)).toBeVisible();
  await expect(region.locator("article")).toHaveCount(0);
  await region.getByText("Check my pickups").click();
  await expect(region.getByText(/No current or upcoming/)).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(region.getByText("Check my pickups")).toBeVisible();
});

test("leaving the planner cancels an in-flight schedule read", async ({ page }) => {
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  let called = false;
  const region = await visit(page, async (r) => {
    called = true;
    await delayed;
    return r.fulfill({ json: { items: [pickup], more: false } });
  });
  await region.getByText("Check my pickups").click();
  await expect.poll(() => called).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(region.getByText("Check my pickups")).toBeVisible();
  release();
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await expect(region).toHaveCount(0);
  await page.getByRole("link", { name: "My planner", exact: true }).click();
  await expect(region.getByText("Check my pickups")).toBeVisible();
  await expect(region.locator("article")).toHaveCount(0);
});
