import { randomUUID } from "node:crypto";
import { database } from "./database.js";
import { digest, lockAccount, resolveSession } from "./identity.js";
import { post } from "./ledger.js";
export function createReceivingTransaction(session) {
    return (raw, cmd, run) => database.$transaction(async (tx) => {
        const initial = await session(raw, tx);
        if (!initial)
            return "SIGN_IN";
        await lockAccount(tx, initial.id);
        const actor = await session(raw, tx);
        if (!actor || actor.id !== initial.id)
            return "SIGN_IN";
        const { cooperativeId, id: actorId } = actor;
        const { operation, reference, lineId, key, confirmation, ...fields } = cmd;
        const scope = { cooperativeId };
        const identity = { ...scope, actorId, operation, keyHash: digest(key) };
        const input = JSON.stringify([operation, lineId, reference, key, fields]);
        const fingerprint = digest(JSON.stringify([input, confirmation]));
        const unique = { cooperativeId_id: { cooperativeId, id: lineId } };
        return run(actor, {
            async lock() {
                await tx.$queryRaw `SELECT cooperativeId FROM Fund WHERE cooperativeId=${cooperativeId} FOR UPDATE`;
            },
            async replay() {
                const previous = await tx.commandResult.findUnique({
                    where: { cooperativeId_actorId_operation_keyHash: identity },
                });
                if (!previous)
                    return null;
                if (previous.fingerprint !== fingerprint)
                    return "IDEMPOTENCY_CONFLICT";
                return previous.outcome;
            },
            async line() {
                await tx.$queryRaw `SELECT id FROM PurchaseLine WHERE cooperativeId=${cooperativeId} AND id=${lineId} FOR UPDATE`;
                const line = await tx.purchaseLine.findUnique({
                    where: unique,
                    select: {
                        received: true,
                        refunded: true,
                        quantity: true,
                        totalCost: true,
                        purchase: {
                            select: {
                                journal: { select: { kind: true, amount: true } },
                                proposal: { select: { state: true, quantity: true, totalCost: true } },
                            },
                        },
                    },
                });
                if (!line)
                    return null;
                const { journal, proposal } = line.purchase;
                if (journal.kind !== "purchase" ||
                    proposal.state !== "PURCHASED" ||
                    proposal.quantity !== line.quantity ||
                    !proposal.totalCost.equals(line.totalCost) ||
                    !journal.amount.equals(line.totalCost))
                    return null;
                return {
                    ordered: line.quantity,
                    received: line.received,
                    refunded: line.refunded,
                    totalCost: line.totalCost.toFixed(2),
                };
            },
            async duplicate() {
                const where = { ...scope, reference };
                return !!(operation === "receive"
                    ? await tx.delivery.findFirst({ where, select: { id: true } })
                    : await tx.supplierRefund.findFirst({ where, select: { id: true } }));
            },
            review: (line) => digest(JSON.stringify([identity, input, line])),
            async save(result) {
                const recordId = randomUUID();
                const related = { ...scope, id: recordId, lineId, reference };
                const outcome = { ...result, recordId };
                const journal = async (kind) => post(tx, {
                    ...scope,
                    actorId,
                    kind,
                    source: recordId,
                    amount: result.amount,
                    key: "goods-" + identity.keyHash,
                    command: input,
                });
                if (cmd.operation === "refund") {
                    const entry = await journal("supplierRefund");
                    await tx.supplierRefund.create({
                        data: {
                            ...related,
                            treasurerId: actorId,
                            quantity: cmd.quantity,
                            amount: result.amount,
                            journalId: entry.id,
                        },
                    });
                    await tx.purchaseLine.update({
                        where: unique,
                        data: { refunded: { increment: cmd.quantity } },
                    });
                }
                else {
                    const { accepted, rejected, reason } = cmd;
                    const entry = accepted ? await journal("receive") : null;
                    await tx.delivery.create({
                        data: {
                            ...related,
                            staffId: actorId,
                            accepted,
                            rejected,
                            reason: reason || null,
                            journalId: entry?.id ?? null,
                        },
                    });
                    if (accepted) {
                        const batch = await tx.batch.create({
                            data: {
                                ...scope,
                                deliveryId: recordId,
                                quantity: accepted,
                                onHand: accepted,
                                totalCost: result.amount,
                                extraCentUnits: result.extraCentUnits,
                            },
                        });
                        outcome.batchId = batch.id;
                        await tx.stockMovement.create({
                            data: {
                                ...scope,
                                actorId,
                                batchId: batch.id,
                                kind: "RECEIVE",
                                quantity: accepted,
                                cost: result.amount,
                                source: recordId,
                            },
                        });
                        await tx.purchaseLine.update({
                            where: unique,
                            data: { received: { increment: accepted } },
                        });
                    }
                }
                await tx.commandResult.create({ data: { ...identity, fingerprint, outcome } });
                return outcome;
            },
        });
    }, { isolationLevel: "ReadCommitted" });
}
export const receivingTransaction = createReceivingTransaction(resolveSession);
