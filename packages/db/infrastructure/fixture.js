import { database } from "./database.js";
import { post } from "./ledger.js";
const opening = "opening-001";
const capitalAmount = "15000.00";
const terms = { quantity: 40, totalCost: "10000.00" };
const productTerms = { name: "Tomatoes", grade: "A", unit: "box" };
const quoteTerms = { revision: 1, maximum: terms.quantity, unitPrice: "250.00", delivery: "0.00" };
const proposalTerms = { ...terms, sellingPrice: "350.00", threshold: 1, eligibleCount: 1 };
// Called only from the local demo command and isolated tests. No public purchase route.
export async function supplyFixture(cooperativeId, treasurer, operator) {
    const scope = { cooperativeId };
    const source = "supply-001";
    const suffix = cooperativeId === "campus" ? "" : " " + cooperativeId.slice(0, 12);
    const memberName = "Opening capital" + suffix;
    const farmerName = "Mwangaza Farm" + suffix;
    return database.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM Cooperative WHERE id=${cooperativeId} FOR UPDATE`;
        const { accountId: actorId } = await tx.membership.findFirstOrThrow({
            where: {
                ...scope,
                active: true,
                account: { username: treasurer },
                grants: { some: { role: "TREASURER" } },
            },
        });
        // Compare original sources only. Later receipts, refunds and balances may change.
        if (await tx.journal.findFirst({ where: scope, select: { id: true } })) {
            const original = await tx.contribution.findFirst({
                where: {
                    ...scope,
                    reference: opening,
                    amount: capitalAmount,
                    member: { account: { username: memberName } },
                    journal: {
                        source: opening,
                        kind: "capital",
                        amount: capitalAmount,
                        debit: "cash",
                        credit: "memberCapital",
                    },
                },
                select: { memberId: true, recordedById: true, journal: { select: { actorId: true } } },
            });
            if (!original || original.recordedById !== original.journal.actorId)
                throw Error("SUPPLY_FIXTURE_CONFLICT");
            const paidById = original.recordedById;
            const previous = await tx.purchaseLine.findFirst({
                where: {
                    ...scope,
                    ...terms,
                    purchase: {
                        paidById,
                        journal: {
                            source,
                            kind: "purchase",
                            amount: terms.totalCost,
                            actorId: paidById,
                            debit: "advances",
                            credit: "cash",
                        },
                        proposal: {
                            ...proposalTerms,
                            state: "PURCHASED",
                            treasurerId: paidById,
                            quote: {
                                ...quoteTerms,
                                series: source,
                                product: productTerms,
                                farmer: { account: { username: farmerName } },
                            },
                            eligibleVoterProposalRows: {
                                some: {
                                    memberId: original.memberId,
                                    voteEligibilityRows: { some: { approve: true } },
                                },
                            },
                        },
                    },
                },
                select: { id: true },
            });
            if (!previous)
                throw Error("SUPPLY_FIXTURE_CONFLICT");
            return previous.id;
        }
        const context = { ...scope, actorId, command: "supply-fixture-v1" };
        // Legacy foreign keys require a capital source and a supplier. Neither can sign in.
        async function sourceParty(label) {
            const party = await tx.account.create({
                data: {
                    username: label,
                    passwordHash: "disabled",
                    memberships: { create: { cooperativeId, active: false } },
                },
            });
            return party.id;
        }
        const memberId = await sourceParty(memberName);
        const farmerId = await sourceParty(farmerName);
        const capital = await post(tx, {
            ...context,
            source: opening,
            key: opening,
            kind: "capital",
            amount: capitalAmount,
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
            data: { ...scope, ...productTerms },
        });
        const quote = await tx.farmerQuote.create({
            data: {
                ...scope,
                productId: product.id,
                farmerId,
                series: source,
                ...quoteTerms,
            },
        });
        const proposal = await tx.proposal.create({
            data: {
                ...scope,
                ...proposalTerms,
                quoteId: quote.id,
                treasurerId: actorId,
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
    }, { isolationLevel: "ReadCommitted" });
}
