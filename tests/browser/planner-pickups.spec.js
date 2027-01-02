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
    r.fulfill({
      json: { username: "student", deviceScope: "b".repeat(64), roles: ["BUYER"], csrf: "fixture" },
    }),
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
  await expect(region.getByText("Overlaps pickup")).toHaveCount(0);
  expect(calls).toBe(1);
  await region.getByText("Hide pickups").click();
  await expect(check).toBeFocused();
  await check.click();
  await expect(region.getByText("Ready for pickup")).toBeVisible();
  await page.clock.fastForward(121000);
  await expect(region.locator("article")).toHaveCount(0);
});

test("checked-in pickups survive closing without stale class conflicts or stored waits", async ({
  page,
}, info) => {
  const waiting = { ...pickup, arrived: true, windowEnded: true, waitMinutes: 17 };
  let calls = 0;
  const region = await visit(page, (r) => {
    calls++;
    const items =
      calls === 1
        ? [waiting]
        : calls === 2
          ? [{ ...waiting, state: "PAUSED", waitMinutes: 19 }]
          : [];
    return r.fulfill({ json: { items, more: false } });
  });
  await page.getByLabel("Class, event or deadline").fill("Physics lab");
  await page.locator("input[name=when]").fill("2030-01-04T10:30");
  await page.getByRole("button", { name: "Add to planner" }).click();
  const stored = () => page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
  const before = await stored();
  const check = region.getByText("Check my pickups");
  await check.press("Enter");
  await expect(region.getByText(/17 min since check-in/)).toBeVisible();
  await expect(region.getByText(/Pickup window ended/)).toBeVisible();
  await expect(region.getByText(/Physics lab/)).toHaveCount(0);
  await expect(region.getByText(/Arrival recorded/)).toBeVisible();
  expect(await stored()).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await region.screenshot({ path: info.outputPath("waiting-pickup.png") });
  await region.getByText("Refresh pickups").press("Enter");
  await expect(region.getByText(/19 min since check-in/)).toBeVisible();
  await expect(region.getByText(/Pickup paused/)).toBeVisible();
  await expect(region.getByText(/Ready for pickup/)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(region.locator("article")).toHaveCount(0);
  await check.press("Enter");
  await expect(region.getByText(/No current or upcoming/)).toBeVisible();
});

test("invalid wait data clears the last check and allows a fresh check", async ({ page }) => {
  const items = [
    { ...pickup, arrived: true, windowEnded: false, waitMinutes: 0 },
    { ...pickup, arrived: true, windowEnded: false, waitMinutes: -1 },
    { ...pickup, windowEnded: true, waitMinutes: null },
    { ...pickup, arrived: true, windowEnded: false, waitMinutes: 1 },
  ];
  const region = await visit(page, (r) =>
    r.fulfill({ json: { items: [items.shift()], more: false } }),
  );
  const check = region.getByText("Check my pickups");
  await check.click();
  await expect(region.getByText(/Less than a minute since check-in/)).toBeVisible();
  await region.getByText("Refresh pickups").click();
  await expect(region.getByText(/Could not check pickups/)).toBeVisible();
  await expect(region.locator("article")).toHaveCount(0);
  await check.click();
  await expect(region.getByText(/Could not check pickups/)).toBeVisible();
  await check.click();
  await expect(region.getByText(/1 min since check-in/)).toBeVisible();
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

test("an earlier weekly class overlaps a pickup until that occurrence is shortened", async ({
  page,
}, info) => {
  let calls = 0;
  const region = await visit(page, (r) => {
    calls++;
    return r.fulfill({ json: { items: [pickup], more: false } });
  });
  const add = page.getByRole("button", { name: "Add to planner" });
  const form = page.locator("form").filter({ has: add });
  const title = form.getByLabel("Class, event or deadline");
  const minutes = form.getByLabel("Duration (minutes)");
  await title.fill("Studio");
  await form.getByLabel("Date and time (EAT)").fill("2029-12-28T09:00");
  await minutes.fill("90");
  await form.getByLabel("Repeat").selectOption("2");
  await add.click();
  await expect(minutes).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Studio" })).toHaveCount(2);
  await region.getByText("Check my pickups").click();
  await expect(region.getByText("2030-01-04 · 09:00–10:30 · Studio")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("soko.personal.v2." + "b".repeat(64))),
  ).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ fullPage: true, path: info.outputPath("duration.png") });
  const edit = page.getByLabel(/Edit duration for Studio on 2030/);
  await edit.press("Enter");
  const field = page.locator("details[open]").getByLabel("Duration (minutes)");
  await field.fill("1441");
  await page.locator("details[open]").getByRole("button", { name: "Save duration" }).click();
  await expect(field).toBeFocused();
  await field.fill("60");
  await field.press("Enter");
  await expect(edit).toBeFocused();
  await expect(region.getByText("Overlaps pickup")).toHaveCount(0);
  await expect(page.getByText("2029-12-28 · 09:00–10:30 EAT")).toBeVisible();
  expect(calls).toBe(1);
  await page.getByLabel("Save on this device").check();
  await page.reload();
  await expect(page.getByText("2030-01-04 · 09:00–10:00 EAT")).toBeVisible();
  await region.getByText("Check my pickups").click();
  await expect(region.getByText("Ready for pickup")).toBeVisible();
  await expect(region.getByText("Overlaps pickup")).toHaveCount(0);
});

test("dismissing a conflict in week two preserves the draft without adding either week", async ({
  page,
}) => {
  await visit(page, (r) => r.abort());
  const title = page.getByLabel("Class, event or deadline");
  const when = page.getByLabel("Date and time (EAT)");
  const add = page.getByRole("button", { name: "Add to planner" });
  await title.fill("Essay due");
  await when.fill("2030-01-04T10:00");
  await add.click();
  await title.fill("Algorithms");
  await when.fill("2029-12-28T09:00");
  await page.getByLabel("Repeat").selectOption("2");
  const duration = page.getByRole("spinbutton", { name: "Duration (minutes)" });
  await duration.fill("61");
  const prompts = [];
  page.on("dialog", async (dialog) => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await add.click();
  expect(prompts).toEqual([expect.stringContaining("Essay due")]);
  await expect(page.getByRole("checkbox", { name: "Algorithms" })).toHaveCount(0);
  await expect(title).toHaveValue("Algorithms");
  await duration.fill("60");
  await add.click();
  await expect(page.getByRole("checkbox", { name: "Algorithms" })).toHaveCount(2);
  expect(prompts).toHaveLength(1);
});

test("window blur clears pickup times and cancels a pending refresh", async ({ page }) => {
  let calls = 0;
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const region = await visit(page, async (r) => {
    if (++calls === 2) await pending;
    return r.fulfill({ json: { items: [pickup], more: false } });
  });
  const check = region.getByText("Check my pickups");
  await check.click();
  await expect(region.getByText("Ready for pickup")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(check).toBeVisible();
  await expect(region.locator("article")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await check.click();
  await expect.poll(() => calls).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  try {
    await expect(check).toBeVisible();
  } finally {
    release();
  }
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(check).toBeVisible();
  await expect(region.locator("article")).toHaveCount(0);
  expect(calls).toBe(2);
});
