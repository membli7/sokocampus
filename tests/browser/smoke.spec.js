import { test, expect } from "@playwright/test";
test("retry the same-origin connection check with the keyboard", async ({ page }, info) => {
  await page.goto("/check");
  await page.route("**/api/v1/health/ready", (route) => route.abort(), { times: 1 });
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Check connection" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Connection failed");
  const response = page.waitForResponse(new URL("/api/v1/health/ready", page.url()).href);
  await page.getByRole("button", { name: "Check again" }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole("status")).toHaveText("API and database connected.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("connected.png") });
});
test("market comes first and account lookup can recover", async ({ page }, info) => {
  // Parallel checkout tests publish inventory. Keep the empty-market assertion deterministic.
  await page.route("**/api/v1/market", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/identity", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.locator("#account").getByRole("alert")).toContainText("Unable to reach");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByText(/Ordering is closed/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("market.png"), fullPage: true });
  await page.locator("header").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Username")).toBeFocused();
  await page.getByRole("link", { name: "Check connection" }).click();
  await page.getByRole("link", { name: "Back to Campus market" }).click();
  await expect(page.getByRole("heading", { name: "Campus market" })).toBeVisible();
});
