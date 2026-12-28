import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";
test("sign in, change password and switch out", async ({ page }, info) => {
  test.setTimeout(60000);
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { manage, token, database, supplyFixture, campus } = await import("@soko/db");
  const username = "demo-" + token().slice(0, 6),
    password = token(),
    next = token();
  await manage("browser", "create", username, ["STAFF"], password);
  const finance = "finance-" + token().slice(0, 8);
  await manage("browser", "create", finance, ["TREASURER"], token());
  await supplyFixture(campus, finance, "browser");
  await database.$disconnect();
  await page.goto("/?view=Shop%20overview");
  await expect(page.getByRole("heading", { name: "Access restricted" })).toBeVisible();
  async function login(secret) {
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(secret);
    await page.locator("form").getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("main").getByText("Shop staff", { exact: true })).toBeVisible();
  }
  await login(password);
  await expect(page.getByRole("heading", { name: "Shop overview" })).toBeVisible();
  const menu = page.getByText("Menu", { exact: true });
  if (await menu.isVisible()) {
    await menu.press("Enter");
    await page.getByRole("link", { name: "Shop overview" }).press("Escape");
    await expect(menu).toBeFocused();
    await menu.press("Enter");
  }
  await page.getByRole("link", { name: "Shop overview" }).click();
  await expect(page.getByRole("heading", { name: "Shop overview" })).toBeVisible();
  await page.getByText("Tomatoes", { exact: true }).click();
  await expect(
    page.locator(".delivery", { hasText: "supply-001" }).getByText("Outstanding", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".delivery", { hasText: "supply-001" }).getByText("40 of 40", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("account.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText("Account", { exact: true }).click();
  await page.locator("header").getByRole("button", { name: "Change password" }).click();
  await expect(page.getByLabel("Current password")).toBeFocused();
  const second = await page.context().newPage();
  await second.goto("/?view=Shop%20overview");
  await expect(second.getByRole("heading", { name: "Shop overview" })).toBeVisible();
  await page.getByLabel("Current password").fill(password);
  await page.getByLabel("New password").fill(next);
  await page.locator("form").getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await expect(second.getByRole("heading", { name: "Your session changed" })).toBeVisible();
  await expect(second.locator("#account")).toHaveCount(0);
  await second.close();
  await login(next);
  const hub = await page.context().newPage();
  await hub.goto("/campus");
  await expect(hub.getByText("Offline practice quiz ready")).toBeVisible();
  await hub.reload();
  await expect(hub.getByRole("link", { name: "Account", exact: true })).toBeVisible();
  await page.getByText("Account", { exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText(/Signed out/)).toBeVisible();
  await expect(hub.getByRole("heading", { name: "Your session changed" })).toBeVisible();
  await expect(hub.locator("header")).toHaveCount(0);
  await hub.close();
  await page.reload();
  await expect(page.getByLabel("Username")).toBeVisible();
  await page.context().setOffline(true);
  await page.goto("/campus");
  await expect(page.getByRole("heading", { name: "Quick study break" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(username);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await page.context().setOffline(false);
  const identity = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/identity");
  await page.getByRole("link", { name: "Retry Student hub" }).click();
  const response = await identity;
  expect(response.fromServiceWorker()).toBe(false);
  expect(response.ok()).toBe(true);
  expect(Boolean((await response.json()).username)).toBe(false);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
});
