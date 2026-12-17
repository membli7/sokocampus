import { config } from "../../scripts/config.js";
// Use a separate paid purchase on the disposable E2E database. Never consume supply-001.
export async function setup(catalogue = false) {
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
