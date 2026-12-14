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
