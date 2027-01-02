import { test, expect } from "@playwright/test";
import { setup } from "../support/supply.js";
test("buyer recovers, pays and refunds, then collects a second order", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const { staff, finance, password, source, tag } = await setup(true);
  const { database: db, manage, campus, post } = await import("@soko/db");
  const scope = { cooperativeId: campus },
    username = "buyer-" + tag;
  await manage("browser", "create", username, ["BUYER"], password);
  const staffId = (await db.account.findUniqueOrThrow({ where: { username: staff } })).id;
  const pricedById = (await db.account.findUniqueOrThrow({ where: { username: finance } })).id;
  const line = await db.purchaseLine.findFirstOrThrow({
    where: { ...scope, purchase: { journal: { source } } },
    include: { purchase: { include: { proposal: { include: { quote: true } } } } },
  });
  const key = (id) => ({ cooperativeId_id: { ...scope, id } });
  const { slot, listing, batch } = await db.$transaction(async (tx) => {
    const journal = await post(tx, {
      ...scope,
      actorId: staffId,
      kind: "receive",
      source: "received-" + tag,
      command: tag,
      key: tag,
      amount: "10000.00",
    });
    const delivery = await tx.delivery.create({
      data: {
        ...scope,
        staffId,
        lineId: line.id,
        reference: source,
        accepted: 40,
        journalId: journal.id,
      },
    });
    await tx.purchaseLine.update({ where: key(line.id), data: { received: 40 } });
    const batch = await tx.batch.create({
      data: { ...scope, deliveryId: delivery.id, quantity: 40, onHand: 40, totalCost: "10000.00" },
    });
    await tx.stockMovement.create({
      data: {
        ...scope,
        batchId: batch.id,
        actorId: staffId,
        source: delivery.id,
        kind: "RECEIVE",
        quantity: 40,
        cost: "10000.00",
      },
    });
    const listing = await tx.listing.create({
      data: {
        ...scope,
        productId: line.purchase.proposal.quote.productId,
        pricedById,
        price: "350.00",
        published: true,
      },
    });
    const start = Math.ceil(Date.now() / 60000) * 60000 + 86400000;
    const slot = await tx.pickupSlot.create({
      data: {
        ...scope,
        staffId,
        startsAt: new Date(start),
        endsAt: new Date(start + 3600000),
        capacity: 1,
      },
    });
    return { slot, listing, batch };
  });
  try {
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.locator("form").getByRole("button", { name: "Sign in" }).click();
    const basket = page.getByRole("region", { name: "Your basket" });
    await expect(basket.getByText(/Add produce below/)).toBeVisible();
    const tile = page.locator("article").filter({ hasText: tag });
    await tile.getByText("Add to basket").click();
    await basket.getByText("Remove", { exact: true }).click();
    await expect(basket.getByText(/Add produce below/)).toBeVisible();
    await tile.getByText("Add to basket").click();
    const pickup = basket.locator('input[name="pickup"][value="' + slot.id + '"]');
    await pickup.check();
    await basket.getByLabel(/Quantity for/).fill("3");
    await expect(basket.getByRole("button", { name: /Reserve for/ })).toHaveCount(0);
    await basket.getByText("Update", { exact: true }).click();
    await expect(basket.getByText("KSh 1,050.00").first()).toBeVisible();
    await pickup.check();
    await db.listing.update({ where: key(listing.id), data: { price: "360.50" } });
    await basket.getByRole("button", { name: /Reserve for/ }).click();
    await expect(basket.getByRole("alert")).toContainText("prices changed");
    await pickup.check();
    await expect(basket.getByRole("button", { name: /Reserve for/ })).toContainText("1,081.50");
    await basket.screenshot({ path: info.outputPath("review.png") });
    await basket.getByRole("button", { name: /Reserve for/ }).press("Enter");
    await expect(basket.getByRole("timer")).toContainText("remaining");
    await expect(tile.getByText("37 available")).toBeVisible();
    await basket.screenshot({ path: info.outputPath("hold.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await db.customerOrder.updateMany({
      where: { ...scope, slotId: slot.id },
      data: { createdAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
    });
    await page.reload();
    await basket.getByText("Choose another time").click();
    await expect(basket.getByLabel(/Quantity for/)).toHaveValue("3");
    await expect(tile.getByText("40 available")).toBeVisible();
    expect((await db.batch.findUniqueOrThrow({ where: key(batch.id) })).reserved).toBe(0);
    async function reserve() {
      await pickup.check();
      await basket.getByRole("button", { name: /Reserve for/ }).click();
      await expect(basket.getByRole("timer")).toBeVisible();
    }
    await reserve();
    // Simulate a count arriving while the buyer still sees the payment button.
    await db.batch.update({ where: key(batch.id), data: { blocked: true } });
    await basket.getByRole("button", { name: /Simulate payment of/ }).press("Enter");
    await expect(basket.getByRole("alert")).toContainText("Payment paused");
    await page.reload();
    await expect(basket.getByText("Check stock again")).toBeVisible();
    await expect(basket.getByRole("button", { name: /Simulate payment of/ })).toHaveCount(0);
    await basket.screenshot({ path: info.outputPath("stock-pause.png") });
    await db.batch.update({ where: key(batch.id), data: { blocked: false } });
    await basket.getByText("Check stock again").click();
    await expect(basket.getByRole("button", { name: /Simulate payment of/ })).toBeEnabled();
    await basket.getByText("Cancel hold", { exact: true }).click();
    await basket.getByText("Confirm cancellation").click();
    await expect(basket.getByText(/Hold cancelled/)).toBeVisible();
    await reserve();
    await basket.getByText("Simulate failed payment").click();
    await expect(basket.getByRole("alert")).toContainText("payment failed");
    await expect(basket.getByLabel(/Quantity for/)).toHaveValue("3");
    await reserve();
    await basket.screenshot({ path: info.outputPath("checkout.png") });
    const pay = basket.getByRole("button", { name: /Simulate payment of/ });
    await expect(pay).toContainText("1,081.50");
    await page.route(
      "**/api/v1/orders",
      async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
      },
      { times: 1 },
    );
    await pay.click();
    await expect(basket.getByRole("alert")).toContainText("Result unknown");
    const summary = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/v1/receipt" && !url.searchParams.has("reveal");
    });
    await pay.press("Enter");
    expect((await (await summary).json()).code === null).toBe(true);
    const receipt = page.getByRole("region", { name: "Payment receipt" });
    await expect(receipt.getByText("Simulated M-Pesa receipt")).toBeVisible();
    await expect(receipt.getByText("Show collection code")).toBeVisible();
    await receipt.screenshot({ path: info.outputPath("receipt.png") });
    await receipt.getByText("Show collection code").click();
    await expect(receipt.getByLabel("Private collection code")).toBeVisible();
    await receipt.getByText("Hide collection code").click();
    await expect(receipt.getByLabel("Private collection code")).toHaveCount(0);
    await receipt.getByText("View my order").click();
    await expect(page.getByRole("heading", { name: "My orders" })).toBeVisible();
    await expect(receipt.getByText("Show collection code")).toBeVisible();
    const order = page.locator(".order-history").filter({ hasText: "Paid · Awaiting packing" });
    await order.getByText("Cancel order", { exact: true }).click();
    await order.getByText("Keep order").click();
    await order.getByText("Cancel order", { exact: true }).click();
    await order.getByRole("button", { name: /Confirm refund of/ }).click();
    await expect(page.getByText("Order cancelled. Simulated refund recorded.")).toBeVisible();
    await expect(receipt.getByText("Simulated refund", { exact: true })).toBeVisible();
    await expect(receipt.getByText(/collection code invalidated/i)).toBeVisible();
    await expect(receipt.getByText("Show collection code")).toHaveCount(0);
    await page
      .locator(".order-history")
      .filter({ hasText: "Cancelled · Refunded" })
      .screenshot({ path: info.outputPath("refunded.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect((await db.batch.findUniqueOrThrow({ where: key(batch.id) })).reserved).toBe(0);
    await page.getByText("Back to Campus market").click();
    await tile.getByText("Add to basket").click();
    await reserve();
    await pay.click();
    await receipt.getByText("Show collection code").click();
    const code = await receipt.getByLabel("Private collection code").textContent();
    await receipt.getByText("Hide collection code").click();
    await receipt.getByText("View my order").click();
    const paid = await db.customerOrder.findFirstOrThrow({
      where: { ...scope, slotId: slot.id, state: "PAID" },
    });
    const activeSlot = await db.pickupSlot.update({
      where: key(slot.id),
      data: { startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 3540000) },
    });
    const shop = await browser.newPage({ viewport: page.viewportSize() });
    shop.setDefaultTimeout(10000);
    try {
      await shop.goto(new URL(page.url()).origin);
      await shop.getByLabel("Username").fill(staff);
      await shop.getByLabel("Password", { exact: true }).fill(password);
      await shop.locator("form").getByRole("button", { name: "Sign in" }).click();
      await shop.getByRole("button", { name: "Pickup queue" }).click();
      const queue = shop.getByRole("region", { name: "Pickup queue" });
      await queue.getByLabel("Order reference").fill(paid.id.slice(0, 8));
      await queue.getByLabel("Order status").selectOption("PAID");
      const filtered = shop.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/v1/shop/queue" &&
          url.searchParams.get("search") === paid.id.slice(0, 8) &&
          url.searchParams.get("status") === "PAID"
        );
      });
      await queue.getByRole("button", { name: "Apply filters", exact: true }).click();
      expect((await filtered).status()).toBe(200);
      await expect(queue.locator(".queue-row")).toHaveCount(1);
      await expect(queue.locator(".queue-row")).toContainText(paid.id);
      await expect(queue.getByRole("button", { name: "Start packing", exact: true })).toBeVisible();
      await queue.screenshot({ path: info.outputPath("queue.png") });
      await queue.getByRole("button", { name: "Start packing", exact: true }).click();
      await expect(queue.getByRole("button", { name: "Mark ready", exact: true })).toBeEnabled();
      await page.getByText("Refresh orders").click();
      const latest = page.locator(".order-history").filter({ hasText: paid.id });
      await expect(latest.getByText("Packing", { exact: true }).first()).toBeVisible();
      await queue.getByRole("button", { name: "Mark ready", exact: true }).click();
      await expect(queue.locator(".badge")).toHaveText("Ready");
      await queue.getByRole("button", { name: "Record arrival", exact: true }).click();
      await expect(
        queue.getByRole("button", { name: "Confirm collection", exact: true }),
      ).toBeEnabled();
      await queue.getByLabel("Order status").selectOption({ label: "Waiting buyers" });
      await queue.getByRole("button", { name: "Apply filters", exact: true }).press("Enter");
      await expect(queue.getByText(/Longest wait first/)).toBeVisible();
      await expect(queue.locator(".queue-row")).toContainText(paid.id);
      await expect(queue.getByText(/^Waiting \d+ min/)).toBeVisible();
      await expect(queue.getByLabel("Collection code")).toHaveValue("");
      await queue.screenshot({ path: info.outputPath("ready.png") });
      expect(await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      const ordersPage = page.url();
      await page.goto("/campus#planner");
      const pickups = page.getByRole("region", { name: "Market pickups" });
      await expect(pickups).toBeVisible();
      // Plan a class starting 30 minutes before the real buyer's window, in EAT.
      const classStart = new Date(activeSlot.startsAt.getTime() + (180 - 30) * 60000);
      await page.getByLabel("Class, event or deadline").fill("Chemistry tutorial");
      await page.getByLabel("Date and time (EAT)").fill(classStart.toISOString().slice(0, 16));
      await page.getByLabel("Duration (minutes)").fill("60");
      await page.getByRole("button", { name: "Add to planner" }).click();
      await pickups.getByText("Check my pickups").click();
      await expect(pickups.getByText(/Chemistry tutorial/)).toBeVisible();
      await expect(pickups.getByText(/Ready for pickup · Arrival recorded/)).toBeVisible();
      await expect(pickups.getByText(/since check-in/)).toBeVisible();
      await pickups.screenshot({ path: info.outputPath("planner-ready.png") });
      // End this fictional window while staff still have the order ready.
      await db.pickupSlot.update({
        where: key(slot.id),
        data: { endsAt: new Date(Date.now() - 1000) },
      });
      await pickups.getByText("Refresh pickups").click();
      await expect(pickups.getByText("Pickup window ended")).toBeVisible();
      await expect(pickups.getByText(/Chemistry tutorial/)).toHaveCount(0);
      await expect(pickups.getByText(/Arrival recorded/)).toBeVisible();
      await page.goto(ordersPage);
      await expect(receipt.getByText("Show collection code")).toBeVisible();
      const entry = queue.getByLabel("Collection code");
      await entry.fill(code);
      await shop.evaluate(() => window.dispatchEvent(new Event("blur")));
      expect(await entry.evaluate((input) => input.value.length)).toBe(0);
      await expect(queue.locator(".badge")).toHaveText("Ready");
      await entry.fill(code);
      await queue.getByRole("button", { name: "Confirm collection", exact: true }).press("Enter");
      await expect(queue.getByText(/Collection confirmed/)).toBeVisible();
      await expect(queue.getByText(/Waited/)).toBeVisible();
      await queue.screenshot({ path: info.outputPath("collected.png") });
      await queue.getByRole("button", { name: "Refresh queue" }).click();
      await expect(queue.getByText(/No waiting buyers/)).toBeVisible();
      // The receipt was open before staff collected. Recheck without refreshing the page.
      await receipt.getByText("Show collection code").click();
      await expect(receipt.getByText("Collection code no longer active.")).toBeVisible();
      await expect(receipt.getByLabel("Private collection code")).toHaveCount(0);
      await page.getByText("Refresh orders").click();
      await expect(latest.getByText("Collected", { exact: true }).first()).toBeVisible();
      await expect(latest.getByText("Show collection code")).toHaveCount(0);
      await expect(latest.getByText("Cancel order")).toHaveCount(0);
      await page.goto("/campus#planner");
      await pickups.getByText("Check my pickups").click();
      await expect(pickups.getByText(/No current or upcoming/)).toBeVisible();
    } finally {
      await shop.close();
    }
  } finally {
    await db.listing.update({ where: key(listing.id), data: { published: false } });
    await db.pickupSlot.updateMany({
      where: { ...scope, id: slot.id, committed: 0 },
      data: { startsAt: new Date(Date.now() - 30000) },
    });
  }
});
