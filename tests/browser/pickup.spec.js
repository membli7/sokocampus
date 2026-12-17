import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";
test("staff schedule and edit a Nairobi pickup", async ({ page }, info) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { manage, token, database, campus } = await import("@soko/db");
  const username = "slot-" + token().slice(0, 10),
    password = token();
  await manage("browser", "create", username, ["STAFF"], password);
  const staff = await database.account.findUniqueOrThrow({ where: { username } });
  try {
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.locator("form").getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Pickup times" }).click();
    const date = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
    await page.getByLabel("Starts", { exact: true }).fill(date + "T09:30");
    await page.getByLabel("Ends", { exact: true }).fill(date + "T09:00");
    await page.getByLabel("Capacity (orders)").fill("12");
    await page.getByText("Add pickup time", { exact: true }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("after the start");
    await page.getByLabel("Ends", { exact: true }).fill(date + "T10:00");
    await page.getByText("Add pickup time", { exact: true }).click();
    await expect(page.getByText("0 of 12 booked")).toBeVisible();
    await page.getByRole("button", { name: /Edit .*09:30/ }).click();
    await expect(page.getByLabel("Starts", { exact: true })).toHaveValue(date + "T09:30");
    await page.getByLabel("Capacity (orders)").fill("15");
    await page.getByText("Save changes", { exact: true }).click();
    await expect(page.getByText("0 of 15 booked")).toBeVisible();
    // Simulate committed capacity before buyer reservations land.
    await database.pickupSlot.updateMany({
      where: { cooperativeId: campus, staffId: staff.id },
      data: { committed: 15 },
    });
    await page.getByText("Refresh schedule").click();
    await expect(page.getByText("Full", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Edit .*09:30/ }).click();
    await expect(page.getByLabel("Starts", { exact: true })).toHaveAttribute("readonly", "");
    await page.getByLabel("Capacity (orders)").fill("16");
    await page.getByText("Save changes", { exact: true }).click();
    await expect(page.getByText("15 of 16 booked")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath("pickup.png"), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    const where = { cooperativeId: campus, staffId: staff.id };
    const slots = await database.pickupSlot.findMany({ where });
    await database.outboxJob.deleteMany({
      where: {
        cooperativeId: campus,
        operation: "slot-start",
        source: { in: slots.map((s) => s.id) },
      },
    });
    await database.pickupSlot.deleteMany({ where });
  }
});
