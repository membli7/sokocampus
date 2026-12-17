import { test, expect } from "@playwright/test";
test("shared interface", async ({ page, baseURL }, info) => {
    const response = await page.goto("/preview");
    if (!baseURL?.endsWith(":3100")) {
        expect(response?.status()).toBe(404);
        return;
    }
    for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 1024 });
        if (width === 390) {
            await page.getByText("Menu", { exact: true }).press("Enter");
            await expect(page.getByRole("link", { name: "Shop overview" })).toBeVisible();
            await page.keyboard.press("Escape");
        }
        const button = page.getByRole("button", { name: "Check availability" });
        await expect(page.getByText("KSh 1,250,000.00")).toBeVisible();
        await expect(page.getByText("Reserve")).toBeDisabled();
        await button.hover();
        await expect(button).toHaveCSS("background-color", "rgb(24, 40, 33)");
        await page.getByLabel("Boxes").focus();
        await page.keyboard.press("Tab");
        await expect(button).toBeFocused();
        await expect(button).toHaveCSS("outline-style", "solid");
        await page.keyboard.press("Enter");
        await expect(page.locator("main").getByRole("alert")).toBeVisible();
        await page.screenshot({ path: info.outputPath("preview-" + width + ".png"), fullPage: true });
        await page.getByLabel("Boxes").fill("1");
        await button.click();
        await expect(page.getByText("Checking…")).toBeDisabled();
        await expect(page.getByRole("status")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.reload();
    }
});
