import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";
test("a staff session from another cooperative cannot open the campus shop", async ({ page, baseURL, }) => {
    process.env.DATABASE_URL = config("e2e").DATABASE_URL;
    const { database, token, digest } = await import("@soko/db");
    const raw = token(), name = "away-" + token().slice(0, 10);
    const account = await database.account.create({
        data: {
            username: name,
            passwordHash: "disabled",
            memberships: {
                create: { cooperative: { create: { id: name } }, grants: { create: { role: "STAFF" } } },
            },
        },
    });
    await database.session.create({
        data: { accountId: account.id, digest: digest(raw), expiresAt: new Date(Date.now() + 60000) },
    });
    await page
        .context()
        .addCookies([{ name: "soko", value: raw, url: new URL("/", baseURL).href, httpOnly: true }]);
    await page.goto("/?view=Shop%20overview");
    await expect(page.getByRole("heading", { name: "Access restricted" })).toBeVisible();
    await expect(page.locator("header a", { hasText: "Shop overview" })).toHaveCount(0);
    expect((await page.request.get("/api/v1/shop/incoming")).status()).toBe(401);
});
test("treasurer and buyer permissions coexist and both paging directions restore focus", async ({ page, }, info) => {
    process.env.DATABASE_URL = config("e2e").DATABASE_URL;
    const { manage, token } = await import("@soko/db");
    const username = "dual-" + token().slice(0, 8), password = token();
    await manage("browser", "create", username, ["BUYER", "TREASURER"], password);
    // The integration suite covers database pagination. Isolate keyboard behavior with 22 rows.
    await page.route("**/api/v1/shop/incoming*", (route) => {
        const second = new URL(route.request().url()).searchParams.has("cursor");
        return route.fulfill({
            headers: second ? {} : { "X-Next-Cursor": "next" },
            json: Array.from({ length: second ? 2 : 20 }, (_, i) => ({
                id: String(i),
                reference: "supply-" + (second ? 21 + i : i + 1),
                supplier: "Mwangaza Farm",
                product: "Tomatoes",
                grade: "A",
                unit: "box",
                ordered: 40,
                received: 38,
                refunded: 0,
                outstanding: 2,
            })),
        });
    });
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.locator("form").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Shop overview" })).toBeVisible();
    await expect(page.locator("header a", { hasText: "My orders" })).toHaveCount(1);
    const heading = page.getByRole("heading", { name: "Incoming deliveries" });
    await expect(page.locator(".delivery")).toHaveCount(20);
    await page.getByRole("button", { name: "Next deliveries" }).press("Enter");
    await expect(page.locator(".delivery")).toHaveCount(2);
    await expect(heading).toBeFocused();
    await page.getByRole("button", { name: "Previous deliveries" }).press("Enter");
    await expect(page.locator(".delivery")).toHaveCount(20);
    await expect(heading).toBeFocused();
    await page.locator(".delivery summary").first().press("Enter");
    await expect(page.getByText(/Partially received/).first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath("partial-390.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("treasurer reviews the real supply line without buyer privileges", async ({ page }, info) => {
    process.env.DATABASE_URL = config("e2e").DATABASE_URL;
    const { manage, token, supplyFixture, campus } = await import("@soko/db");
    const username = "books-" + token().slice(0, 8), password = token();
    await manage("browser", "create", username, ["TREASURER"], password);
    await supplyFixture(campus, username, "browser");
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.locator("form").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Shop overview" })).toBeFocused();
    await expect(page.locator("header a", { hasText: "My orders" })).toHaveCount(0);
    await page.locator(".delivery summary", { hasText: "Tomatoes" }).press("Enter");
    await expect(page.getByText("Outstanding", { exact: true })).toBeVisible();
    for (const [width, height] of [
        [390, 844],
        [720, 512],
    ]) {
        await page.setViewportSize({ width, height });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath("treasurer-" + width + ".png"), fullPage: true });
    }
    await page.goto("/?view=My%20orders");
    await expect(page.getByRole("heading", { name: "Access restricted" })).toBeVisible();
});
test("navigation depends on grants independently of their order", async ({ page }) => {
    const roles = ["STAFF", "TREASURER", "BUYER"];
    for (let mask = 0; mask < 8; mask++) {
        const grants = ["MEMBER", "FARMER", ...roles.filter((_, i) => mask & (1 << i))];
        await page.route("**/api/v1/identity", (route) => route.fulfill({ json: { username: "fictional", roles: grants, csrf: "fixture" } }), { times: 1 });
        await page.goto("/");
        await expect(page.getByText("Account", { exact: true })).toBeVisible();
        const links = page.locator("header nav a");
        await expect(links).toHaveText(mask & 3 ? ["Campus market", "Shop overview"] : ["Campus market"]);
        await expect(page.locator(".account a", { hasText: "My orders" })).toHaveCount(mask & 4 ? 1 : 0);
    }
});
