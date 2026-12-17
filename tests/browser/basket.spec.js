import { test, expect } from "@playwright/test";
import { setup } from "../support/supply.js";
test("buyer reviews stock and price, reserves and returns to the basket after timeout", async ({
  page,
}, info) => {
  test.setTimeout(60000);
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
  } finally {
    await db.listing.update({ where: key(listing.id), data: { published: false } });
    await db.pickupSlot.updateMany({
      where: { ...scope, id: slot.id, committed: 0 },
      data: { startsAt: new Date(Date.now() - 30000) },
    });
  }
});
