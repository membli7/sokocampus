import { test, expect } from "@playwright/test";
test("visitor recovers from failure, filters produce and refreshes availability", async ({ page, }, info) => {
    // Browser-only responses isolate failure and availability states. The MySQL
    // workflow test checks the real publication rules.
    let available = 40;
    let phase = "error";
    await page.route("**/api/v1/market", async (route) => {
        if (phase === "error")
            return route.fulfill({ status: 503, json: { code: "MARKET_UNAVAILABLE" } });
        return route.fulfill({
            json: phase === "empty"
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
    await expect(page.locator(".weekly-pick").getByText("KSh 350.00")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("catalogue.png"), fullPage: true });
    await page.getByRole("button", { name: "Choose pickup time" }).press("Enter");
    await expect(page.getByText(/No stock has been reserved/)).toBeVisible();
    await page.getByLabel("Search produce").fill("mango");
    await page.getByRole("button", { name: "Clear filters" }).press("Enter");
    await expect(page.getByText("40 available")).toBeVisible();
    available = 0;
    await refresh.click();
    await expect(page.getByText("Sold out", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose pickup time" })).toHaveCount(0);
    await page.getByLabel("In stock only").check();
    await expect(page.getByText("No produce matches your filters.")).toBeVisible();
});
test("market reflows, filters by farm and recovers from missing photos and sold-out stock", async ({ page, }, info) => {
    const items = [
        {
            name: "Grade A tomatoes",
            farm: "Mwangaza Farm",
            photo: "/produce/tomatoes.jpg",
            available: 40,
        },
        { name: "Carrots", farm: "Valley Farm", photo: "/produce/carrots.jpg", available: 0 },
        { name: "Green peppers", farm: "Hillside Farm", photo: "/produce/missing.jpg", available: 6 },
        { name: "Spinach", farm: "Hillside Farm", available: 10 },
    ].map((entry, i) => ({
        ...entry,
        id: String(i),
        grade: "A",
        unit: i ? "bunch" : "box",
        price: "350.00",
    }));
    await page.route("**/api/v1/market", (route) => route.fulfill({ json: items }));
    await page.goto("/");
    const cards = page.locator(".produce-grid article");
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(2).getByText("Photo unavailable")).toBeVisible();
    await expect(page.locator(".weekly-pick h2")).toHaveText("Grade A tomatoes");
    for (const [width, columns] of [
        [1440, 3],
        [800, 2],
        [360, 1],
    ]) {
        await page.setViewportSize({ width, height: width === 360 ? 800 : 1024 });
        const grid = page.locator(".produce-grid");
        expect(await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length)).toBe(columns);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const photo = cards.first().getByRole("img");
        await expect(photo).toBeVisible();
        const box = await photo.boundingBox();
        if (!box)
            throw Error("Missing photo");
        expect(Math.abs(box.width / box.height - 4 / 3)).toBeLessThan(0.02);
        await page.screenshot({ path: info.outputPath("grid-" + width + ".png"), fullPage: true });
    }
    await page.getByLabel("Search produce").fill("  VALLEY ");
    await expect(cards).toHaveCount(1);
    await page.getByRole("button", { name: "See available produce" }).press("Enter");
    await expect(page.getByLabel("Search produce")).toBeFocused();
    await expect(page.getByLabel("In stock only")).toBeChecked();
    await expect(cards).toHaveCount(3);
    await expect(page.getByText("Sold out", { exact: true })).toHaveCount(0);
    await page.getByLabel("Search produce").fill("hillside");
    await expect(cards).toHaveCount(2);
    await page.getByText("Refresh market").click();
    await expect(cards).toHaveCount(2);
    await expect(page.getByLabel("Search produce")).toHaveValue("hillside");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards).toHaveCount(4);
});
