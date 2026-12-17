import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";
// Use a separate paid purchase on the disposable E2E database. Never consume supply-001.
async function setup(catalogue = false) {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, manage, campus, supplyFixture, post, token } = await import("@soko/db");
  const tag = token().slice(0, 10),
    staff = "goods-" + tag,
    finance = "cash-" + tag,
    password = token();
  await manage("browser", "create", staff, ["STAFF"], password);
  await manage("browser", "create", finance, ["TREASURER"], password);
  await supplyFixture(campus, finance, "browser");
  const scope = { cooperativeId: campus },
    source = "carrots-" + tag;
  await database.$transaction(async (tx) => {
    const { id: actorId } = await tx.account.findUniqueOrThrow({ where: { username: finance } });
    const { memberId } = await tx.contribution.findFirstOrThrow({
      where: { ...scope, reference: "opening-001" },
    });
    const { farmerId } = await tx.farmerQuote.findFirstOrThrow({
      where: { ...scope, series: "supply-001" },
    });
    const context = { ...scope, actorId, command: source, amount: "10000.00" };
    const capital = await post(tx, {
      ...context,
      source: "capital-" + tag,
      key: "capital-" + tag,
      kind: "capital",
    });
    await tx.contribution.create({
      data: {
        ...scope,
        memberId,
        recordedById: actorId,
        amount: capital.amount,
        reference: capital.source,
        journalId: capital.id,
      },
    });
    const name = catalogue ? "Carrots " + tag : "Carrots";
    const product = await tx.product.upsert({
      where: {
        cooperativeId_name_grade_unit: { ...scope, name, grade: "A", unit: "box" },
      },
      create: { ...scope, name, grade: "A", unit: "box" },
      update: {},
    });
    const quote = await tx.farmerQuote.create({
      data: {
        ...scope,
        farmerId,
        productId: product.id,
        revision: 1,
        series: source,
        maximum: 40,
        unitPrice: "249.00",
        delivery: "40.00",
      },
    });
    const terms = { quantity: 40, totalCost: "10000.00" };
    const proposal = await tx.proposal.create({
      data: {
        ...scope,
        ...terms,
        quoteId: quote.id,
        treasurerId: actorId,
        sellingPrice: "350.00",
        threshold: 1,
        eligibleCount: 1,
        state: "PURCHASED",
        publishedAt: new Date(),
        deadline: new Date(Date.now() + 86400000),
      },
    });
    const voter = await tx.eligibleVoter.create({
      data: { ...scope, proposalId: proposal.id, memberId },
    });
    await tx.vote.create({ data: { ...scope, eligibilityId: voter.id, approve: true } });
    const payment = await post(tx, { ...context, source, key: source, kind: "purchase" });
    const purchase = await tx.purchase.create({
      data: { ...scope, proposalId: proposal.id, paidById: actorId, journalId: payment.id },
    });
    await tx.purchaseLine.create({ data: { ...scope, ...terms, purchaseId: purchase.id } });
  });
  return { staff, finance, password, source, tag };
}
async function login(page, username, password) {
  await page.goto("/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Incoming deliveries" })).toBeVisible();
}
test("receive a partial delivery and settle the balance with a simulated refund", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const { staff, finance, password, source } = await setup();
  await login(page, staff, password);
  const row = page.locator(".delivery").filter({ hasText: source });
  await row.locator("summary").press("Enter");
  await expect(row.getByText("Record supplier refund")).toHaveCount(0);
  await row.getByText("Receive goods").click();
  await row.getByLabel("Delivery note reference").fill("note-" + source);
  await row.getByLabel("Accepted").fill("38");
  await row.getByLabel("Rejected", { exact: true }).fill("2");
  await row.getByText("Review receipt").click();
  await expect(row.getByRole("alert")).toContainText("Explain rejected");
  await row.getByLabel("Reason if rejected").fill("Two boxes damaged");
  await row.getByText("Review receipt").click();
  await expect(row.getByText("KSh 9,500.00")).toBeVisible();
  await expect(row.getByText("KSh 500.00")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("review.png"), fullPage: true });
  // Lose the response after commit, then replay the same confirmation.
  await page.route(
    "**/api/v1/shop/receiving",
    async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  await row.getByText("Confirm receipt").click();
  await row.getByText("Retry confirmation").click();
  await expect(page.getByText(/38 on hand/)).toBeVisible();
  await expect(row.getByText("2 of 40")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("batch.png"), fullPage: true });
  await page.getByText("Account", { exact: true }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await login(page, finance, password);
  await row.locator("summary").press("Enter");
  await expect(row.getByText("Receive goods")).toHaveCount(0);
  await row.getByText("Record supplier refund").click();
  await expect(row.getByLabel("Refund reference")).toBeFocused();
  await row.getByLabel("Refund reference").fill("refund-" + source);
  await row.getByLabel("Units to refund").fill("2");
  await expect(row.getByLabel("Units to refund")).toHaveValue("2");
  await expect(row.getByLabel("Refund reference")).toHaveValue("refund-" + source);
  await row.getByText("Review refund").click();
  await expect(row.getByText("KSh 500.00")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("refund.png"), fullPage: true });
  await row.getByText("Confirm simulated refund").click();
  await expect(page.getByText(/Simulated supplier refund recorded/)).toBeVisible();
  await expect(page.getByText(/0 outstanding/)).toBeVisible();
  await expect(page.locator(".delivery summary", { hasText: "supply-001" })).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/");
  await expect(
    page.getByText("No produce listed yet").or(page.getByText("Shop produce", { exact: true })),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Carrots", exact: true })).toHaveCount(0);
});
test("staff edit received produce and only a treasurer can list and reprice it", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const { staff, finance, password, source, tag } = await setup(true);
  const title = "Fresh carrots " + tag;
  await login(page, staff, password);
  const row = page.locator(".delivery").filter({ hasText: source });
  await row.locator("summary").press("Enter");
  await row.getByText("Receive goods").click();
  await row.getByLabel("Delivery note reference").fill("all-" + source);
  await row.getByLabel("Accepted").fill("40");
  await row.getByText("Review receipt").click();
  await row.getByText("Confirm receipt").click();
  await expect(page.getByText(/40 on hand/)).toBeVisible();
  const products = page.getByRole("button", { name: "Products & prices" });
  await products.click();
  const card = page.locator(".product-row").filter({ hasText: tag });
  await expect(card.getByText("Unpriced")).toBeVisible();
  await expect(card.getByText("Set price")).toHaveCount(0);
  await card.getByText("Edit product").click();
  await card.getByLabel("Market name").fill(title);
  await card.getByLabel("Public farm name").fill("Mwangaza Farm");
  await card.getByLabel("Grade").fill("Premium");
  await card.getByLabel("Unit label").fill("crate");
  await card.getByLabel("Produce photo").selectOption("/produce/carrots.jpg");
  await card.getByText("Review product").click();
  await expect(card.getByText("Save product", { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await card.screenshot({ path: info.outputPath("details.png") });
  await card.getByText("Save product", { exact: true }).click();
  await expect(page.getByText(/saved. Off sale/)).toBeVisible();
  await page.getByText("Account", { exact: true }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await login(page, finance, password);
  await products.click();
  await expect(card.getByText("Edit product")).toHaveCount(0);
  await card.getByText("Set price").click();
  await card.getByLabel(/Selling price/).fill("0");
  await card.getByText("Review price").click();
  await expect(card.getByRole("alert")).toContainText("positive");
  await card.getByLabel(/Selling price/).fill("350");
  await card.getByLabel("List on Campus market").check();
  await card.getByText("Review price").click();
  await expect(card.getByText("KSh 350.00")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await card.screenshot({ path: info.outputPath("pricing.png") });
  const committed = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/shop/products") && r.request().method() === "POST",
  );
  await card.getByText("Confirm price").click();
  await expect(page.getByText(/saved. Listed/)).toBeVisible();
  const saved = await committed;
  const payload = saved.request().postDataJSON();
  const repeat = async (data) =>
    page.request.post("/api/v1/shop/products", {
      headers: {
        Origin: new URL(page.url()).origin,
        "X-CSRF": saved.request().headers()["x-csrf"] ?? "",
      },
      data: data,
    });
  const replay = await repeat(payload);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toEqual(await saved.json());
  expect((await repeat({ ...payload, price: "351.00" })).status()).toBe(409);
  expect((await repeat({ ...payload, key: crypto.randomUUID() })).status()).toBe(409);
  const market = await page.context().browser()?.newPage({ viewport: page.viewportSize() });
  if (!market) throw Error("Missing visitor context");
  await market.goto(new URL("/", page.url()).href);
  const tile = market.locator("article").filter({ hasText: title });
  await expect(tile.getByText("40 available")).toBeVisible();
  await expect(tile.getByText("KSh 350.00")).toBeVisible();
  await expect(tile.getByText("Mwangaza Farm")).toBeVisible();
  await expect(tile.getByText("Grade Premium")).toBeVisible();
  await expect(tile.getByText("Per crate")).toBeVisible();
  await expect(tile.getByRole("img")).toBeVisible();
  const feature = market.locator(".weekly-pick");
  await expect(feature.getByText(title)).toBeVisible();
  await expect(feature.getByText("KSh 350.00")).toBeVisible();
  await expect(feature.getByText("Campus cooperative shop")).toBeVisible();
  await expect(feature.getByRole("img")).toHaveJSProperty("complete", true);
  await market.screenshot({ path: info.outputPath("published.png"), fullPage: true });
  for (const screen of [page, market])
    expect(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  await card.getByText("Manage price").click();
  await card.getByLabel(/Selling price/).fill("360.5");
  await card.getByText("Review price").click();
  await card.getByText("Confirm price").click();
  await expect(card.locator(".product-identity").getByText("KSh 360.50")).toBeVisible();
  await market.getByText("Refresh market").click();
  await expect(tile.getByText("KSh 360.50")).toBeVisible();
  await expect(feature.getByText("KSh 360.50")).toBeVisible();
  const counter = await page
    .context()
    .browser()
    ?.newPage({ baseURL: new URL(page.url()).origin, viewport: page.viewportSize() });
  if (!counter) throw Error("Missing staff context");
  await login(counter, staff, password);
  await counter.getByRole("button", { name: "Stock counts" }).click();
  const batch = counter.locator(".count-row").filter({ hasText: source });
  await batch.locator("summary").click();
  await batch.getByLabel("Physical total").fill("40");
  await batch.getByLabel("Spoiled units").fill("1");
  await batch.getByText("Record count").click();
  await expect(batch.getByRole("alert")).toContainText("Explain");
  await batch.getByLabel(/Evidence/).fill("One crate damaged during storage.");
  await batch.screenshot({ path: info.outputPath("staff-count.png") });
  await batch.getByText("Record count").click();
  await expect(counter.getByText(/Count recorded/)).toBeVisible();
  await expect(batch.getByText("Sales paused")).toBeVisible();
  await expect(batch.getByText("Review loss")).toHaveCount(0);
  await market.getByText("Refresh market").click();
  await expect(tile).toHaveCount(0);
  await page.getByRole("button", { name: "Stock counts" }).click();
  const dispute = page.locator(".count-row").filter({ hasText: source });
  await dispute.locator("summary").click();
  await expect(dispute.getByText("Record recount")).toHaveCount(0);
  await dispute.getByText("Review loss").click();
  const approve = dispute.getByRole("button", { name: /Approve loss of KSh 250.00/ });
  await expect(approve).toBeVisible();
  await dispute.screenshot({ path: info.outputPath("approve-loss.png") });
  for (const screen of [counter, page])
    expect(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  const desktop = page.viewportSize();
  if (desktop?.width === 1440) {
    // Match the CSS viewport available at 200% desktop zoom.
    await page.setViewportSize({ width: desktop.width / 2, height: desktop.height / 2 });
    await dispute.locator("summary").focus();
    await page.keyboard.press("Tab");
    await expect(approve).toBeFocused();
    await expect(approve).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await dispute.screenshot({ path: info.outputPath("loss-reflow.png") });
    await page.setViewportSize(desktop);
  }
  const approval = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/shop/counts") && r.request().method() === "POST",
  );
  await approve.click();
  const original = await approval;
  const writeLoss = (key) =>
    page.request.post("/api/v1/shop/counts", {
      headers: {
        Origin: new URL(page.url()).origin,
        "X-CSRF": original.request().headers()["x-csrf"],
      },
      data: { ...original.request().postDataJSON(), key },
    });
  const recorded = await original.json();
  expect(recorded).toMatchObject({ cost: "250.00", units: 1, onHand: 39 });
  const retries = await Promise.all([
    writeLoss(original.request().postDataJSON().key),
    writeLoss(crypto.randomUUID()),
  ]);
  expect(await retries[0].json()).toEqual(recorded);
  expect(retries[1].status()).toBe(409);
  const { database, campus } = await import("@soko/db");
  const ledger = await database.journal.findMany({
    where: { cooperativeId: campus, kind: "loss", source: recorded.lossId },
  });
  expect(ledger).toHaveLength(1);
  expect(ledger[0].amount.toFixed(2)).toBe("250.00");
  expect(ledger[0]).toMatchObject({ debit: "inventoryLoss", credit: "inventory" });

  await expect(page.getByText(/Loss recorded. 39 on hand/)).toBeVisible();
  await market.getByText("Refresh market").click();
  await expect(tile.getByText("39 available")).toBeVisible();
  await counter.context().close();
  await products.click();
  await card.getByText("Manage price").click();
  await card.getByLabel("List on Campus market").uncheck();
  await card.getByText("Review price").click();
  await card.getByText("Confirm price").click();
  await expect(page.getByText(/saved. Off sale/)).toBeVisible();
  const response = await market.request.get("/api/v1/market");
  expect(await response.json()).not.toContainEqual(expect.objectContaining({ name: title }));
  await market.context().close();
});
