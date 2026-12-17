import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { StockResult, StockTransaction } from "../application/counts";
import { lossValue, type BatchState, type BatchView, type CostBasis } from "../domain/counts";
import { database } from "./database";
import { digest, lockAccount, resolveSession } from "./identity";
import { post } from "./ledger";

const selection = {
  id: true,
  createdAt: true,
  countVersion: true,
  blocked: true,
  onHand: true,
  reserved: true,
  quantity: true,
  extraCentUnits: true,
  totalCost: true,
  stockCountBatchRows: {
    where: { resolvedAt: null },
    take: 2,
    select: {
      id: true,
      createdAt: true,
      observed: true,
      expected: true,
      spoiled: true,
      reason: true,
    },
  },
  delivery: {
    select: {
      reference: true,
      line: {
        select: {
          purchase: {
            select: {
              proposal: {
                select: { quote: { select: { product: { select: { name: true, unit: true } } } } },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.BatchSelect;
type Row = Prisma.BatchGetPayload<{ select: typeof selection }>;
function state(row: Row): BatchState {
  const open = row.stockCountBatchRows;
  const current = open.length === 1 ? open[0] : undefined;
  return {
    id: row.id,
    version: row.countVersion,
    onHand: row.onHand,
    reserved: row.reserved,
    blocked: row.blocked,
    ...(current
      ? {
          pending: {
            ...current,
            createdAt: current.createdAt.toISOString(),
            reason: current.reason ?? "",
          },
        }
      : {}),
  };
}
async function basis(
  tx: Prisma.TransactionClient,
  cooperativeId: string,
  row: Row,
): Promise<CostBasis> {
  const sums = await tx.stockMovement.aggregate({
    where: { cooperativeId, batchId: row.id, kind: { in: ["CONSUME", "LOSS"] } },
    _sum: { quantity: true, cost: true },
  });
  return {
    quantity: row.quantity,
    totalCost: row.totalCost.toFixed(2),
    extraCentUnits: row.extraCentUnits,
    removed: sums._sum.quantity ?? 0,
    removedCost: sums._sum.cost?.toFixed(2) ?? "0.00",
  };
}
export async function batchViews(cooperativeId: string, cursor?: string): Promise<BatchView[]> {
  const anchor = cursor
    ? await database.batch.findUnique({
        where: { cooperativeId_id: { cooperativeId, id: cursor } },
        select: { id: true, createdAt: true, blocked: true },
      })
    : null;
  if (cursor && !anchor) return [];
  const rows = await database.batch.findMany({
    where: {
      cooperativeId,
      ...(anchor
        ? {
            OR: [
              ...(anchor.blocked ? [{ blocked: false }] : []),
              { blocked: anchor.blocked, createdAt: { lt: anchor.createdAt } },
              { blocked: anchor.blocked, createdAt: anchor.createdAt, id: { lt: anchor.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ blocked: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: 21,
    select: selection,
  });
  return Promise.all(
    rows.map(async (row) => {
      const product = row.delivery.line.purchase.proposal.quote.product;
      const batch = state(row);
      const loss = batch.blocked
        ? lossValue(batch, await basis(database, cooperativeId, row))
        : undefined;
      return {
        ...batch,
        ...product,
        reference: row.delivery.reference,
        createdAt: row.createdAt.toISOString(),
        ...(typeof loss === "string" ? { issue: loss } : loss ? { lossCost: loss.cost } : {}),
      };
    }),
  );
}

export function countTransaction(session: typeof resolveSession): StockTransaction {
  return (raw, cmd, run) =>
    database.$transaction(
      async (tx) => {
        const initial = await session(raw, tx);
        if (!initial) return "SIGN_IN";
        await lockAccount(tx, initial.id);
        const actor = await session(raw, tx);
        if (!actor || actor.id !== initial.id) return "SIGN_IN";
        const { id: actorId, cooperativeId } = actor;
        const { batchId, key, action } = cmd;
        const scope = { cooperativeId, batchId };
        const where = { cooperativeId_id: { cooperativeId, id: batchId } };
        const identity = {
          cooperativeId,
          actorId,
          operation: "stock-" + action,
          keyHash: digest(key),
        };
        const fingerprint = digest(JSON.stringify(cmd));
        const save = async (result: StockResult) => {
          await tx.commandResult.create({ data: { ...identity, fingerprint, outcome: result } });
          return result;
        };
        const load = () => tx.batch.findUniqueOrThrow({ where, select: selection });
        return run(actor, {
          async lock() {
            if (action === "approve")
              await tx.$queryRaw`SELECT cooperativeId FROM Fund WHERE cooperativeId=${cooperativeId} FOR UPDATE`;
            await tx.$queryRaw`SELECT id FROM Batch WHERE cooperativeId=${cooperativeId} AND id=${batchId} FOR UPDATE`;
          },
          async replay() {
            const prior = await tx.commandResult.findUnique({
              where: { cooperativeId_actorId_operation_keyHash: identity },
            });
            if (!prior) return null;
            return prior.fingerprint === fingerprint
              ? (prior.outcome as StockResult)
              : "IDEMPOTENCY_CONFLICT";
          },
          async batch() {
            const row = await tx.batch.findUnique({ where, select: selection });
            if (!row) return undefined;
            const batch = state(row);
            if (
              action === "approve" &&
              (await tx.allocation.findFirst({
                where: { ...scope, state: "RESERVED" },
                select: { id: true },
              }))
            )
              batch.activeHold = true;
            return batch;
          },
          async basis() {
            return basis(tx, cooperativeId, await load());
          },
          async count(blocked) {
            if (cmd.action !== "count") throw Error("INVALID_ACTION");
            const { observed, spoiled, reason, expected } = cmd;
            const now = new Date();
            await tx.stockCount.updateMany({
              where: { ...scope, resolvedAt: null },
              data: { resolvedAt: now },
            });
            const count = await tx.stockCount.create({
              data: {
                ...scope,
                staffId: actorId,
                expected,
                observed,
                spoiled,
                reason: reason || null,
                resolvedAt: blocked ? null : now,
              },
            });
            await tx.batch.update({ where, data: { blocked, countVersion: { increment: 1 } } });
            return save({ countId: count.id, onHand: expected, blocked });
          },
          async approve(units, cost, evidence) {
            if (cmd.action !== "approve") throw Error("INVALID_ACTION");
            const { countId } = cmd;
            const closed = await tx.stockCount.updateMany({
              where: { ...scope, id: countId, resolvedAt: null },
              data: { resolvedAt: new Date() },
            });
            if (closed.count !== 1) throw Error("COUNT_CHANGED");
            const lossId = randomUUID();
            const journal = await post(tx, {
              cooperativeId,
              actorId,
              source: lossId,
              kind: "loss",
              amount: cost,
              key: "loss-" + identity.keyHash,
              command: fingerprint,
            });
            await tx.stockLoss.create({
              data: {
                cooperativeId,
                id: lossId,
                countId,
                treasurerId: actorId,
                quantity: units,
                cost,
                evidence,
                journalId: journal.id,
              },
            });
            await tx.stockMovement.create({
              data: {
                ...scope,
                actorId,
                kind: "LOSS",
                quantity: units,
                cost,
                lossId,
                source: lossId,
              },
            });
            const updated = await tx.batch.update({
              where,
              data: {
                onHand: { decrement: units },
                blocked: false,
                countVersion: { increment: 1 },
              },
            });
            return save({ countId, lossId, units, cost, onHand: updated.onHand, blocked: false });
          },
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
}
