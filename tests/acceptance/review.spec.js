import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";
import { reviewPage, tab, type, capture } from "./review-tools.js";
import { reconcile } from "../support/reconcile.js";
const button = (root, name) => root.getByRole("button", { name, exact: true });
async function login(page, role, password) {
  await page.goto("/");
  await type(page, page.getByLabel("Username"), "review-" + role);
  await type(page, page.getByLabel("Password", { exact: true }), password);
  await tab(page, button(page.locator("form"), "Sign in"));
}
test("five-screen visual and keyboard review", async ({ browser, baseURL }) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database: db, token, campus, manage, supplyFixture } = await import("@soko/db");
  const password = token(),
    cleanup = [];
  const open = () => reviewPage(browser, baseURL, cleanup);
  try {
    expect(await db.journal.count()).toBe(0);
    for (const role of ["staff", "treasurer", "buyer"])
      await manage("review", "create", "review-" + role, [role.toUpperCase()], password);
    await supplyFixture(campus, "review-treasurer", "review");
    const staff = await open();
    await login(staff, "staff", password);
    const row = staff.locator(".delivery").filter({ hasText: "supply-001" });
    async function receive(units) {
      if (!(await row.evaluate((el) => el.open))) await row.locator("summary").press("Enter");
      await button(row, "Receive goods").click();
      await row.getByLabel("Delivery note reference").fill("note-" + units);
      await row.getByLabel("Accepted").fill(units);
      await button(row, "Review receipt").click();
      if (units === "38") await capture(staff, "partial");
      await row.getByText("Confirm receipt").click();
      await expect(staff.getByText(new RegExp(units + " on hand"))).toBeVisible();
    }
    await expect(row).toBeVisible();
    await receive("38");
    await expect(row.getByText("2 of 40")).toBeVisible();
    await capture(staff, "outstanding");
    await receive("2");
    await button(staff, "Products & prices").click();
    const card = staff.locator(".product-row").filter({ hasText: "Tomatoes" });
    await expect(card.getByText("Unpriced")).toBeVisible();
    await capture(staff, "unpriced");
    await card.getByText("Edit product").click();
    await card.getByLabel("Public farm name").fill("Mwangaza Farm");
    await card.getByLabel("Produce photo").selectOption("/produce/tomatoes.jpg");
    await card.getByText("Review product").click();
    await button(card, "Save product").click();
    await expect(staff.getByText(/saved. Off sale/)).toBeVisible();
    const finance = await open();
    await login(finance, "treasurer", password);
    await button(finance, "Products & prices").click();
    const product = finance.locator(".product-row").filter({ hasText: "Tomatoes" });
    await product.getByText("Set price").click();
    await product.getByLabel(/Selling price/).fill("350");
    await product.getByLabel("List on Campus market").check();
    await product.getByText("Review price").click();
    await product.getByText("Confirm price").click();
    await expect(finance.getByText(/saved. Listed/)).toBeVisible();
    await capture(finance, "published");
    const { id: staffId } = await db.account.findUniqueOrThrow({
      where: { username: "review-staff" },
    });
    const start = Math.ceil(Date.now() / 60000) * 60000 + 86400000;
    const slot = await db.pickupSlot.create({
      data: {
        cooperativeId: campus,
        staffId,
        startsAt: new Date(start),
        endsAt: new Date(start + 3600000),
        capacity: 1,
      },
    });
    await db.pickupSlot.create({
      data: {
        cooperativeId: campus,
        staffId,
        startsAt: new Date(start + 3600000),
        endsAt: new Date(start + 7200000),
        capacity: 1,
        committed: 1,
      },
    });
    const buyer = await open();
    await buyer.route("**/produce/tomatoes.jpg", (route) => route.abort());
    await buyer.goto("/");
    await expect(buyer.locator(".pick-fallback")).toBeVisible();
    await capture(buyer, "fallback");
    await buyer.unroute("**/produce/tomatoes.jpg");
    await login(buyer, "buyer", password);
    const basket = buyer.getByRole("region", { name: "Your basket" });
    await expect(basket).toBeVisible();
    await expect(buyer.locator(".weekly-pick img")).toBeVisible();
    await expect(buyer.locator("main h1")).toHaveCount(1);
    await expect(buyer.locator("main h2").first()).toHaveText("Your basket");
    await capture(buyer, "market");
    const search = buyer.getByLabel("Search produce");
    await type(buyer, search, "Pineapple");
    await expect(buyer.getByText("No produce matches your filters.")).toBeVisible();
    await capture(buyer, "empty-market");
    await tab(buyer, button(buyer, "Clear filters"));
    await expect(search).toBeFocused();
    await tab(buyer, button(buyer.locator(".produce-grid"), "Add to basket"));
    await type(buyer, basket.getByLabel(/Quantity for/), "30");
    await tab(buyer, button(basket, "Update"));
    await expect(basket.getByText("KSh 10,500.00").first()).toBeVisible();
    await expect(basket.getByText("Full", { exact: true })).toBeVisible();
    await expect(basket.getByRole("radio").last()).toBeDisabled();
    await capture(buyer, "full");
    async function reserve() {
      await tab(buyer, basket.getByRole("radio").first(), "Space");
      await tab(buyer, basket.getByRole("button", { name: /Reserve for/ }));
      await expect(basket.getByRole("timer")).toBeVisible();
    }
    await reserve();
    await db.customerOrder.updateMany({
      where: { slotId: slot.id },
      data: { createdAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
    });
    await buyer.reload();
    await expect(basket.getByText(/Hold expired/)).toBeVisible();
    await expect(basket.getByRole("status").filter({ hasText: "Hold expired" })).toBeVisible();
    await capture(buyer, "expired");
    await tab(buyer, button(basket, "Choose another time"));
    await reserve();
    await tab(buyer, button(basket, "Simulate failed payment"));
    await expect(basket.getByRole("alert")).toContainText("payment failed");
    await expect(basket.getByLabel(/Quantity for/)).toHaveValue("30");
    await capture(buyer, "failed");
    await reserve();
    await tab(buyer, basket.getByRole("button", { name: /Simulate payment of/ }));
    const receipt = buyer.getByRole("region", { name: "Payment receipt" });
    await expect(receipt.getByText("Simulated M-Pesa receipt")).toBeVisible();
    await capture(buyer, "receipt");
    await tab(buyer, button(receipt, "Show collection code"));
    const code = await receipt.getByLabel("Private collection code").textContent();
    await tab(buyer, button(receipt, "Hide collection code"));
    await tab(buyer, receipt.getByText("View my order"));
    await db.pickupSlot.update({
      where: { cooperativeId_id: { cooperativeId: campus, id: slot.id } },
      data: { startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 1800000) },
    });
    await button(staff, "Pickup queue").click();
    const queue = staff.getByRole("region", { name: "Pickup queue" });
    for (const action of ["Start packing", "Mark ready", "Record arrival"])
      await button(queue, action).click();
    const input = queue.getByLabel("Collection code");
    await expect(input).toBeVisible();
    await capture(staff, "ready");
    await input.fill(code === "0000000000" ? "1111111111" : "0000000000");
    await button(queue, "Confirm collection").click();
    await expect(queue.getByRole("alert")).toContainText("does not match");
    await expect(input).toHaveValue("");
    await capture(staff, "invalid");
    await input.fill(code);
    await button(queue, "Confirm collection").press("Enter");
    await expect(queue.locator(".queue-row h3")).toBeFocused();
    await expect(queue.getByText(/Collection confirmed/)).toBeVisible();
    await expect(
      queue.getByRole("status").filter({ hasText: "Collection confirmed" }),
    ).toBeVisible();
    await capture(staff, "collected");
    await expect(buyer.getByText("Collection code no longer active.")).toBeVisible({
      timeout: 20000,
    });
    await button(finance, "Shop report").click();
    const form = finance.locator(".report");
    await form.getByLabel("Category").fill("Transport");
    await form.getByLabel("Amount (KSh)").fill("500");
    await form.getByLabel("Expense reference").fill("trip-001");
    await form.getByLabel("Reason", { exact: true }).fill("Move boxes to campus");
    await button(form, "Review expense").click();
    await form.getByRole("button", { name: /Confirm expense of/ }).click();
    await expect(form.getByText(/Expense recorded/)).toBeVisible();
    expect((await reconcile(0, campus, "e2e")).expected).toMatchObject({
      cash: "15000.00",
      inventory: "2500.00",
      profit: "2500.00",
      sales: "10500.00",
      cost: "7500.00",
    });
    await button(staff, "Shop report").click();
    const report = staff.locator(".report");
    await expect(report.locator(".report-lead")).toContainText("3,000.00");
    await capture(staff, "overview");
    await button(report, "Cost of goods sold").click();
    await expect(report.locator("details")).toHaveCount(1);
    await report.locator("summary").click();
    await expect(report.getByText(/Allocated cost/)).toBeVisible();
    await capture(staff, "filtered");
    await report.getByLabel("From", { exact: true }).fill("2001-01-01");
    await report.getByLabel("Through").fill("2001-01-01");
    await button(report, "Apply filters").click();
    await expect(report.getByText(/No activity in this period/)).toBeVisible();
    await capture(staff, "empty-period");
  } finally {
    await Promise.all(cleanup.map((close) => close()));
    await db.$disconnect();
  }
});
