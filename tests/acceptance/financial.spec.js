import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { config } from "../../scripts/config.js";
import { reconcile } from "../support/reconcile.js";

async function login(page, user, password) {
  await page.goto("/");
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
}
const button = (root, name) => root.getByRole("button", { name, exact: true });
async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function balance(postings, figures) {
  const result = await reconcile(0, "campus", "e2e");
  expect(result).toMatchObject({
    balanced: true,
    postings,
    issues: [],
    expected: { capital: "15000.00", ...figures },
  });
}

test("A–E from opening capital to retained profit on one fresh campus", async ({
  page: staff,
  browser,
  baseURL,
}) => {
  const settings = config("e2e");
  if (!/^sokoaccept[a-f0-9]{24}$/.test(process.env.SOKO_ACCEPTANCE_DB ?? ""))
    throw Error("Disposable database required");
  process.env.DATABASE_URL = settings.DATABASE_URL;
  const { database: db, manage, supplyFixture, campus, token } = await import("@soko/db");
  const password = token();
  const options = { baseURL, viewport: staff.viewportSize() };
  const finance = await browser.newPage(options);
  const buyer = await browser.newPage(options);
  try {
    expect(await db.journal.count()).toBe(0);
    for (const role of ["STAFF", "TREASURER", "BUYER"])
      await manage("acceptance", "create", "demo-" + role.toLowerCase(), [role], password);
    await test.step("A and B · opening and paid supply", async () => {
      let inspected = false;
      await supplyFixture(campus, "demo-treasurer", "acceptance", async (tx) => {
        const [a] = await tx.journal.findMany();
        expect(a).toMatchObject({ kind: "capital", debit: "cash", credit: "memberCapital" });
        expect(a.amount.toFixed(2)).toBe("15000.00");
        const f = await tx.fund.findUniqueOrThrow({ where: { cooperativeId: campus } });
        expect([f.cash, f.deposits, f.advances, f.inventory].map((n) => n.toFixed(2))).toEqual([
          "15000.00",
          "0.00",
          "0.00",
          "0.00",
        ]);
        inspected = true;
      });
      expect(inspected).toBe(true);
      await balance(2, { cash: "5000.00", advances: "10000.00", inventory: "0.00", sales: "0.00" });
    });
    await test.step("C · staff receive and treasurer lists", async () => {
      await login(staff, "demo-staff", password);
      const row = staff.locator(".delivery").filter({ hasText: "supply-001" });
      const summary = row.locator("summary");
      await summary.focus();
      await summary.press("Enter");
      await expect(summary).toBeFocused();
      await expect(summary).toHaveCSS("outline-style", "solid");
      await row.getByText("Receive goods").click();
      await row.getByLabel("Delivery note reference").fill("fresh-40");
      const reference = row.getByLabel("Delivery note reference");
      await reference.focus();
      await staff.keyboard.press("Tab");
      await expect(row.getByLabel("Accepted")).toBeFocused();
      await row.getByLabel("Accepted").fill("40");
      await row.getByText("Review receipt").click();
      await fits(staff);
      await row.getByText("Confirm receipt").click();
      await expect(staff.getByText(/40 on hand/)).toBeVisible();
      await button(staff, "Pickup times").click();
      const day = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10);
      await staff.getByLabel("Starts", { exact: true }).fill(day + "T09:30");
      await staff.getByLabel("Ends", { exact: true }).fill(day + "T10:00");
      await staff.getByLabel("Capacity (orders)").fill("1");
      await button(staff, "Add pickup time").click();
      await expect(staff.getByText("0 of 1 booked")).toBeVisible();
      await login(finance, "demo-treasurer", password);
      await button(finance, "Products & prices").click();
      const card = finance.locator(".product-row").filter({ hasText: "Tomatoes" });
      await card.getByText("Set price").click();
      const price = card.getByLabel(/Selling price/);
      await price.fill("0");
      await card.getByText("Review price").click();
      await expect(card.getByRole("alert")).toContainText("positive");
      await price.fill("350");
      await card.getByLabel("List on Campus market").check();
      await card.getByText("Review price").click();
      await card.getByText("Confirm price").click();
      await expect(finance.getByText(/saved. Listed/)).toBeVisible();
      await balance(3, { advances: "0.00", inventory: "10000.00", sales: "0.00" });
      await button(finance, "Shop report").click();
      await expect(finance.locator(".report").getByText(/potential gross profit/)).toContainText(
        "4,000.00",
      );
    });
    await test.step("D · hold, prepay and collect", async () => {
      await login(buyer, "demo-buyer", password);
      const basket = buyer.getByRole("region", { name: "Your basket" });
      await expect(basket.getByText(/Add produce below/)).toBeVisible();
      const tile = buyer.locator("article").filter({ hasText: "Tomatoes" });
      await expect(tile.getByText("40 available")).toBeVisible();
      await tile.getByText("Add to basket").click();
      await basket.getByLabel(/Quantity for/).fill("30");
      await basket.getByText("Update", { exact: true }).click();
      await expect(basket.getByText("KSh 10,500.00").first()).toBeVisible();
      await basket.locator('input[name="pickup"]').check();
      await basket.getByRole("button", { name: /Reserve for/ }).click();
      await expect(basket.getByRole("timer")).toBeVisible();
      await fits(buyer);
      await basket.getByRole("button", { name: /Simulate payment of/ }).click();
      const receipt = buyer.getByRole("region", { name: "Payment receipt" });
      await expect(receipt.getByText("Simulated M-Pesa receipt")).toBeVisible();
      await balance(4, {
        cash: "15500.00",
        deposits: "10500.00",
        spendable: "5000.00",
        sales: "0.00",
        inventory: "10000.00",
      });
      expect(await db.batch.findFirstOrThrow()).toMatchObject({ onHand: 40, reserved: 30 });
      const report = finance.locator(".report");
      await button(report, "Reset").click();
      await expect(
        report.getByText("Customer deposits", { exact: true }).locator("../.."),
      ).toContainText("10,500.00");
      await expect(report.locator(".report-lead")).toContainText("KSh 0.00");
      await report.getByLabel("Category").fill("Transport");
      await report.getByLabel("Amount (KSh)").fill("5000.01");
      await report.getByLabel("Expense reference").fill("trip-001");
      await report.getByLabel("Reason", { exact: true }).fill("Move boxes to campus");
      await button(report, "Review expense").click();
      await expect(report.getByRole("alert")).toContainText("Customer deposits are protected");
      await expect(report.getByLabel("Expense reference")).toHaveValue("trip-001");
      await balance(4, { cash: "15500.00", spendable: "5000.00" });
      await receipt.getByText("Show collection code").click();
      const code = await receipt.getByLabel("Private collection code").textContent();
      await receipt.getByText("Hide collection code").click();
      await receipt.getByText("View my order").click();
      // Advance only this fictional slot into the pickup window.
      const { id } = await db.pickupSlot.findFirstOrThrow();
      await db.pickupSlot.update({
        where: { cooperativeId_id: { cooperativeId: campus, id } },
        data: { startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 1800000) },
      });
      await button(staff, "Pickup queue").click();
      const queue = staff.getByRole("region", { name: "Pickup queue" });
      for (const step of ["Start packing", "Mark ready", "Record arrival"])
        await button(queue, step).click();
      await fits(staff);
      await queue.getByLabel("Collection code").fill(code);
      await button(queue, "Confirm collection").press("Enter");
      await expect(queue.getByText(/Collection confirmed/)).toBeVisible();
      await expect(queue.locator(".queue-row h3")).toBeFocused();
      await expect(buyer.getByText("Collection code no longer active.")).toBeVisible();
      expect(await db.batch.findFirstOrThrow()).toMatchObject({ onHand: 10, reserved: 0 });
      await balance(6, {
        cash: "15500.00",
        deposits: "0.00",
        sales: "10500.00",
        cost: "7500.00",
        profit: "3000.00",
        inventory: "2500.00",
      });
    });
    await test.step("E · pay expense and compare screen, export and ledger", async () => {
      const r = finance.locator(".report");
      await button(r, "Reset").click();
      await expect(r.locator(".report-lead")).toContainText("3,000.00");
      await expect(r.getByLabel("Category")).toHaveValue("Transport");
      await r.getByLabel("Amount (KSh)").fill("500");
      await button(r, "Review expense").click();
      await expect(r.locator("form.report-group")).toContainText("15,000.00");
      await r.getByRole("button", { name: /Confirm expense of/ }).click();
      await expect(r.getByText(/Expense recorded/)).toBeVisible();
      await expect(
        r.locator(".report-grid").getByText("Operating profit").locator("../.."),
      ).toContainText("2,500.00");
      for (const [label, value] of [
        ["Sales", "KSh 10,500.00"],
        ["Cost of goods sold", "KSh 7,500.00"],
        ["Gross profit", "KSh 3,000.00"],
        ["Operating expenses", "KSh 500.00"],
        ["Retained profit", "KSh 2,500.00"],
        ["Cash", "KSh 15,000.00"],
        ["Inventory value", "KSh 2,500.00"],
        ["Available units", "10"],
        ["Reserved units", "0"],
      ])
        await expect(button(r.locator(".report-grid"), label).locator("../../dd")).toHaveText(
          value,
        );
      await fits(finance);
      await r.locator(".report-summary").screenshot({ path: test.info().outputPath("case-e.png") });
      await balance(7, {
        cash: "15000.00",
        profit: "2500.00",
        inventory: "2500.00",
        deposits: "0.00",
        advances: "0.00",
      });
      const download = finance.waitForEvent("download");
      await button(r, "Export CSV").click();
      const csv = await readFile(await (await download).path(), "utf8");
      for (const line of [
        "sales,10500.00",
        "cost,7500.00",
        "gross,3000.00",
        "expenses,500.00",
        "operating,2500.00",
        "retained,2500.00",
        "cash,15000.00",
        "inventory,2500.00",
        "available,10",
      ])
        expect(csv).toContain(line + ",");
    });
  } finally {
    await Promise.all([buyer.close(), finance.close(), db.$disconnect()]);
  }
});
