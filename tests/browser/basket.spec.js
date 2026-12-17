import { test, expect } from "@playwright/test";
import { setup } from "../support/supply.js";
test("buyer checkout, collection, missed pickup and damaged stock recovery", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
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
    await pay.press("Enter");
    const receipt = page.getByRole("region", { name: "Payment receipt" });
    await expect(receipt.getByText("Simulated M-Pesa receipt")).toBeVisible();
    await expect(receipt.getByText("Show collection code")).toBeVisible();
    await receipt.screenshot({ path: info.outputPath("receipt.png") });
    await receipt.getByText("Show collection code").click();
    const shown = await receipt.getByLabel("Private collection code").count();
    await receipt.getByText("Hide collection code").click();
    expect(shown).toBe(1);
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
    await db.pickupSlot.update({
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
      await queue.getByLabel("Order status").selectOption("ACTIVE");
      const active = shop.waitForResponse(
        (r) =>
          r.url().includes("/shop/queue?") &&
          new URL(r.url()).searchParams.get("status") === "ACTIVE",
      );
      await queue.getByRole("button", { name: "Apply filters", exact: true }).click();
      await active;
      await expect(queue.locator(".queue-row")).toContainText(paid.id);
      await queue.getByRole("button", { name: "Start packing", exact: true }).click();
      await expect(queue.getByRole("button", { name: "Mark ready", exact: true })).toBeEnabled();
      const latest = page.locator(".order-history").filter({ hasText: paid.id });
      await expect(latest.getByText("Packing", { exact: true }).first()).toBeVisible({
        timeout: 12000,
      });
      await queue.getByRole("button", { name: "Mark ready", exact: true }).click();
      await expect(queue.locator(".badge")).toHaveText("Ready");
      await queue.getByRole("button", { name: "Record arrival", exact: true }).click();
      await expect(queue.getByLabel("Collection code")).toBeVisible();
      await expect(latest.getByText("Ready for pickup", { exact: true }).first()).toBeVisible({
        timeout: 12000,
      });
      await expect(queue.getByText(/^Arrived /)).toBeVisible();
      await queue.screenshot({ path: info.outputPath("ready.png") });
      const desktop = shop.viewportSize();
      if (desktop.width === 1440) {
        await shop.setViewportSize({ width: 720, height: 512 });
        await queue.getByLabel("Collection code").focus();
        await shop.keyboard.press("Tab");
        await expect(queue.getByRole("button", { name: "Confirm collection" })).toBeFocused();
        await expect(queue.getByRole("button", { name: "Confirm collection" })).toBeInViewport();
        expect(await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await shop.setViewportSize(desktop);
      }
      expect(await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      const wrong = code === "0000000000" ? "1111111111" : "0000000000";
      await queue.getByLabel("Collection code").fill(wrong);
      await queue.getByRole("button", { name: "Confirm collection" }).click();
      await expect(queue.getByRole("alert")).toContainText("does not match");
      await expect(queue.getByLabel("Collection code")).toHaveValue("");
      await queue.getByLabel("Collection code").fill(code);
      await queue.getByRole("button", { name: "Confirm collection", exact: true }).press("Enter");
      await expect(queue.getByText(/Collection confirmed/)).toBeVisible();
      await expect(queue.getByText(/Waited/)).toBeVisible();
      await queue.screenshot({ path: info.outputPath("collected.png") });
      await expect(queue.locator(".queue-row h3")).toBeFocused();
      await expect(queue.getByText(/^Handed over /)).toBeVisible();
      await expect(latest.getByText("Collected", { exact: true }).first()).toBeVisible({
        timeout: 12000,
      });
      await expect(latest.getByText("Collection code no longer active.")).toBeVisible();
      await expect(latest.getByText("Show collection code")).toHaveCount(0);
      await expect(latest.getByText("Cancel order")).toHaveCount(0);
      await latest.screenshot({ path: info.outputPath("buyer-collected.png") });
      await queue.getByLabel("Order status").selectOption("COLLECTED");
      await queue.getByRole("button", { name: "Apply filters" }).click();
      await expect(queue.getByText(/^Handed over /)).toBeVisible();
      await exceptions({
        page,
        shop,
        queue,
        db,
        scope,
        key,
        staffId,
        finance,
        password,
        source,
        tag,
        batch,
        info,
      });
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

async function exceptions({
  page,
  shop,
  queue,
  db,
  scope,
  key,
  staffId,
  finance,
  password,
  source,
  tag,
  batch,
  info,
}) {
  for (const kind of ["missed", "damage"]) {
    const start = Math.ceil(Date.now() / 60000) * 60000 + (kind === "missed" ? 12 : 13) * 60000;
    const slot = await db.pickupSlot.create({
      data: {
        ...scope,
        staffId,
        startsAt: new Date(start),
        endsAt: new Date(start + 3600000),
        capacity: 1,
      },
    });
    try {
      await page.getByText("Back to Campus market").click();
      const tile = page.locator("article").filter({ hasText: tag });
      await tile.getByText("Add to basket").click();
      const basket = page.getByRole("region", { name: "Your basket" });
      await basket.locator('input[name="pickup"][value="' + slot.id + '"]').check();
      await basket.getByRole("button", { name: /Reserve for/ }).click();
      await basket.getByRole("button", { name: /Simulate payment of/ }).click();
      await page.getByText("View my order").click();
      const paid = await db.customerOrder.findFirstOrThrow({
        where: { ...scope, slotId: slot.id, state: "PAID" },
      });
      const latest = page.locator(".order-history").filter({ hasText: paid.id });
      await expect(latest.getByText("Show collection code")).toBeVisible();
      if (kind === "missed") {
        await db.pickupSlot.update({
          where: key(slot.id),
          data: { startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() - 1000) },
        });
      } else {
        await shop.getByRole("button", { name: "Stock counts" }).click();
        const count = shop.locator(".count-row").filter({ hasText: source });
        await count.locator("summary").click();
        await count.getByLabel("Physical total").fill("39");
        await count.getByLabel("Spoiled units").fill("1");
        await count.getByLabel(/Evidence/).fill("Reserved box damaged before pickup");
        await count.getByText("Record count").click();
        await expect(count.getByText("Sales paused")).toBeVisible();
        await shop.getByRole("button", { name: "Pickup queue" }).click();
      }
      await queue.getByLabel("Order reference").fill(paid.id.slice(0, 8));
      await queue.getByLabel("Order status").selectOption(kind === "missed" ? "MISSED" : "BLOCKED");
      await queue.getByRole("button", { name: "Apply filters", exact: true }).click();
      const row = queue.locator(".queue-row").filter({ hasText: paid.id });
      const review = row.getByRole("button", {
        name: kind === "missed" ? "Resolve missed pickup" : "Resolve stock loss",
      });
      await review.click();
      await row.getByText("Keep order").click();
      await review.click();
      await queue.screenshot({ path: info.outputPath(kind + ".png") });
      await row.getByRole("button", { name: "Confirm refund" }).click();
      await expect(row.getByText(/Simulated refund recorded/)).toBeVisible();
      await expect(latest.getByText("Collection code invalidated.", { exact: false })).toBeVisible({
        timeout: 12000,
      });
      await expect(latest.getByText("Show collection code")).toHaveCount(0);
      expect(await db.batch.findUniqueOrThrow({ where: key(batch.id) })).toMatchObject({
        reserved: 0,
        onHand: 39,
        blocked: kind === "damage",
      });
      expect((await db.pickupSlot.findUniqueOrThrow({ where: key(slot.id) })).committed).toBe(0);
    } finally {
      await db.pickupSlot.updateMany({
        where: { ...scope, id: slot.id, committed: 0 },
        data: { startsAt: new Date(Date.now() - 61000), endsAt: new Date(Date.now() - 1000) },
      });
    }
  }
  const treasurer = await shop.context().browser().newPage({ viewport: shop.viewportSize() });
  try {
    await treasurer.goto(new URL(page.url()).origin);
    await treasurer.getByLabel("Username").fill(finance);
    await treasurer.getByLabel("Password", { exact: true }).fill(password);
    await treasurer.locator("form").getByRole("button", { name: "Sign in" }).click();
    await treasurer.getByRole("button", { name: "Stock counts" }).click();
    const dispute = treasurer.locator(".count-row").filter({ hasText: source });
    await dispute.locator("summary").click();
    await dispute.getByText("Review loss").click();
    await dispute.getByRole("button", { name: /Approve loss of KSh 250.00/ }).click();
    await expect(treasurer.getByText(/Loss recorded. 38 on hand/)).toBeVisible();
    await shop.getByRole("button", { name: "Shop report" }).click();
    const report = shop.locator(".report");
    await expect(report.getByText("Cooperative balances")).toBeVisible();
    await report.getByRole("combobox", { name: "Batch" }).selectOption(batch.id);
    await report.getByText("Apply filters", { exact: true }).click();
    await expect(report.locator(".report-lead")).toContainText("KSh 110.50");
    await expect(report.locator(".report-grid")).toContainText("KSh 9,500.00");
    await expect(report.locator(".report-grid")).not.toContainText("Operating profit");
    await expect(report.getByText(/Projected returns/)).toBeVisible();
    expect(await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await report.locator(".report-lead").scrollIntoViewIfNeeded();
    await report
      .locator(".report-summary")
      .screenshot({ path: info.outputPath("shop-report.png") });
    const downloading = shop.waitForEvent("download");
    await report.getByText("Export CSV").click();
    const { readFile } = await import("node:fs/promises");
    const csv = await readFile(await (await downloading).path(), "utf8");
    expect(csv).toContain("gross,110.50,Selection");
    expect(csv).toContain("losses,250.00,Selection");
    expect(csv).toContain("available,38,Selection");
    await report.getByRole("button", { name: "Cost of goods sold" }).click();
    await expect(report.getByRole("heading", { name: "Collections and costs" })).toBeFocused();
    await expect(report.locator("details")).toHaveCount(1);
    await report.locator("summary").click();
    await expect(report.locator("details")).toContainText("250.00");
    await page.getByText("Back to Campus market").click();
    await expect(
      page.locator("article").filter({ hasText: tag }).getByText("38 available"),
    ).toBeVisible();
  } finally {
    await treasurer.close();
  }
}
