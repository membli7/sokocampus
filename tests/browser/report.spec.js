import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { setup } from "../support/supply.js";

async function login(page, user, password) {
  await page.goto("/");
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Shop report" }).click();
}
test("staff report, CSV and expense review with linked correction", async ({ page }, info) => {
  test.setTimeout(90000);
  const { staff, finance, password, tag } = await setup(true);
  await page.route("**/api/v1/shop/report**", (route) => route.abort(), { times: 1 });
  await login(page, staff, password);
  const report = page.locator(".report");
  await expect(report.getByRole("alert")).toBeVisible();
  await report.getByText("Retry report").click();
  await expect(report.getByText("Cooperative balances")).toBeVisible();
  await expect(report.getByText("Review expense")).toHaveCount(0);
  await expect(report.getByText("Open pickup queue")).toBeVisible();
  await report.getByLabel("From", { exact: true }).fill("2001-01-01");
  await report.getByLabel("Through").fill("2001-01-01");
  await report.getByText("Apply filters").click();
  await expect(report.getByText(/No activity in this period/)).toBeVisible();
  const download = page.waitForEvent("download");
  await report.getByText("Export CSV").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("2001-01-01,2001-01-01,All,period");
  expect(csv).toContain("gross,0.00,Selection");
  await report.getByText("Open pickup queue").click();
  await expect(page.getByRole("heading", { name: "Pickup queue" })).toBeVisible();
  const treasury = await page
    .context()
    .browser()
    .newPage({ viewport: page.viewportSize(), baseURL: new URL(page.url()).origin });
  try {
    await login(treasury, finance, password);
    const r = treasury.locator(".report");
    await expect(r.getByText("Cooperative balances")).toBeVisible();
    await r.locator(".report-summary").screenshot({ path: info.outputPath("summary.png") });
    if (info.project.name === "desktop") {
      await treasury.setViewportSize({ width: 720, height: 512 });
      await expect(r.getByRole("combobox", { name: "Batch" })).toBeVisible();
      expect(
        await treasury.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      await treasury.setViewportSize(page.viewportSize());
    }
    await r.getByLabel("Category").fill("Transport");
    await r.getByLabel("Amount (KSh)").fill("5.25");
    const reference = "demo-" + tag;
    await r.getByLabel("Expense reference").fill(reference);
    await r.getByLabel("Reason", { exact: true }).fill("Move crates to the pickup desk");
    await r.getByText("Review expense").click();
    const confirm = r.getByRole("button", { name: /Confirm expense of/ });
    await expect(confirm).toContainText("5.25");
    await r.locator("form.report-group").screenshot({ path: info.outputPath("expense.png") });
    await confirm.click();
    await expect(r.getByText(/Expense recorded/)).toBeVisible();
    await r.getByText("Expense history", { exact: true }).click();
    await expect(r.getByRole("heading", { name: "Cooperative expense history" })).toBeVisible();
    const source = r.locator("details").filter({ hasText: reference });
    await source.locator("summary").click();
    await source.getByRole("button", { name: "Reverse expense" }).click();
    await r.getByLabel("Correction reference").fill("undo-" + tag);
    await r.getByLabel("Reason for reversal").fill("Recorded against the wrong delivery");
    await r.getByText("Review reversal").click();
    await r.getByRole("button", { name: /Confirm reversal of/ }).click();
    await expect(r.getByText(/Expense reversed/)).toBeVisible();
    await expect(r.getByText(/Reversed by/).first()).toBeAttached();
    expect(await treasury.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    await treasury.close();
  }
});
