import { database } from "./index";
import { resolveSession } from "./identity";
import { post } from "./ledger";

// Called only from the local demo command and isolated tests. No public purchase route.
export async function supplyFixture(cooperativeId: string, treasurer: string, operator: string) {
  const scope = { cooperativeId };
  const source = "supply-001";
  return database.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM Cooperative WHERE id=${cooperativeId} FOR UPDATE`;
      const { accountId: actorId } = await tx.membership.findFirstOrThrow({
        where: {
          ...scope,
          active: true,
          account: { username: treasurer },
          grants: { some: { role: "TREASURER" } },
        },
      });
      const previous = await tx.purchaseLine.findFirst({
        where: { ...scope, purchase: { journal: { kind: "purchase", source } } },
      });
      if (previous) return previous.id;
      if (await tx.journal.count({ where: scope })) throw Error("Requires an unused demo ledger");
      const context = { ...scope, actorId, command: "supply-fixture-v1" };
      // Legacy foreign keys require a capital source and a supplier. Neither can sign in.
      async function sourceParty(label: string) {
        const party = await tx.account.create({
          data: {
            username: label,
            passwordHash: "disabled",
            memberships: { create: { cooperativeId, active: false } },
          },
        });
        return party.id;
      }
      const suffix = cooperativeId === "campus" ? "" : " " + cooperativeId.slice(0, 12);
      const memberId = await sourceParty("Opening capital" + suffix);
      const farmerId = await sourceParty("Mwangaza Farm" + suffix);
      const capital = await post(tx, {
        ...context,
        source: "opening-001",
        key: "opening-001",
        kind: "capital",
        amount: "15000.00",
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
      const product = await tx.product.create({
        data: { ...scope, name: "Tomatoes", grade: "A", unit: "box" },
      });
      const quote = await tx.farmerQuote.create({
        data: {
          ...scope,
          productId: product.id,
          farmerId,
          series: source,
          revision: 1,
          maximum: 40,
          unitPrice: "250.00",
          delivery: "0.00",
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
          publishedAt: new Date(),
          deadline: new Date(Date.now() + 86400000),
          state: "PURCHASED",
        },
      });
      const eligibility = await tx.eligibleVoter.create({
        data: { ...scope, proposalId: proposal.id, memberId },
      });
      await tx.vote.create({ data: { ...scope, eligibilityId: eligibility.id, approve: true } });
      const payment = await post(tx, {
        ...context,
        source,
        key: source,
        kind: "purchase",
        amount: terms.totalCost,
      });
      const purchase = await tx.purchase.create({
        data: { ...scope, proposalId: proposal.id, paidById: actorId, journalId: payment.id },
      });
      const line = await tx.purchaseLine.create({
        data: { ...scope, ...terms, purchaseId: purchase.id },
      });
      await tx.identityAudit.create({
        data: { actor: operator, action: "seed paid supply fixture", subject: line.id },
      });
      return line.id;
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function incomingDeliveries(raw: string) {
  const actor = await resolveSession(raw);
  if (!actor) return "SIGN_IN";
  if (!actor.roles.some((r) => r === "STAFF" || r === "TREASURER")) return "DENIED";
  const rows = await database.purchaseLine.findMany({
    where: {
      cooperativeId: actor.cooperativeId,
      purchase: { proposal: { state: "PURCHASED" }, journal: { kind: "purchase" } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      quantity: true,
      received: true,
      refunded: true,
      purchase: {
        select: {
          journal: { select: { source: true } },
          proposal: {
            select: {
              quote: {
                select: {
                  product: { select: { name: true, grade: true, unit: true } },
                  farmer: { select: { account: { select: { username: true } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  return rows
    .map(({ id, quantity, received, refunded, purchase }) => {
      const { product, farmer } = purchase.proposal.quote;
      return {
        id,
        reference: purchase.journal.source,
        supplier: farmer.account.username,
        product: product.name,
        grade: product.grade,
        unit: product.unit,
        ordered: quantity,
        received,
        refunded,
        outstanding: quantity - received - refunded,
      };
    })
    .filter((row) => row.outstanding > 0);
}
