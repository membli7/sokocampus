import { test, expect } from "@playwright/test";

test("visitor recovers from failure, filters produce and refreshes availability", async ({
  page,
}, info) => {
  // Browser-only responses isolate failure and availability states. The MySQL
  // workflow test checks the real publication rules.
  let available = 40;
  let phase = "error";
  await page.route("**/api/v1/market", async (route) => {
    if (phase === "error")
      return route.fulfill({ status: 503, json: { code: "MARKET_UNAVAILABLE" } });
    return route.fulfill({
      json:
        phase === "empty"
          ? []
          : [{ id: "demo", name: "Tomatoes", grade: "A", unit: "box", price: "350.00", available }],
    });
  });
  await page.goto("/");
  await expect(page.getByText("Market unavailable")).toBeVisible();
  phase = "empty";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No produce listed yet")).toBeVisible();
  phase = "published";
  const refresh = page.getByRole("button", { name: "Refresh market" });
  await refresh.click();
  await expect(page.getByText("40 available")).toBeVisible();
  await expect(page.getByText("KSh 350.00")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("catalogue.png"), fullPage: true });
  await page.getByLabel("Search produce").fill("mango");
  await page.getByRole("button", { name: "Clear filters" }).press("Enter");
  await expect(page.getByText("40 available")).toBeVisible();
  available = 0;
  await refresh.click();
  await expect(page.getByText("Sold out")).toBeVisible();
  await page.getByLabel("In stock only").check();
  await expect(page.getByText("No produce matches your filters.")).toBeVisible();
});
