import { test, expect, type Page } from "@playwright/test";
import { config } from "../../scripts/config";

// Use a separate paid purchase on the disposable E2E database. Never consume supply-001.
async function setup() {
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
    const product = await tx.product.upsert({
      where: {
        cooperativeId_name_grade_unit: { ...scope, name: "Carrots", grade: "A", unit: "box" },
      },
      create: { ...scope, name: "Carrots", grade: "A", unit: "box" },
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
  return { staff, finance, password, source };
}

async function login(page: Page, username: string, password: string) {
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
  await row.getByLabel("Refund reference").fill("refund-" + source);
  await row.getByLabel("Units to refund").fill("2");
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
  await expect(page.getByText("No produce listed yet")).toBeVisible();
});
