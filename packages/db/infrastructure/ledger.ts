import type { Prisma } from "@prisma/client";
import { digest } from "./identity";
import { cents, decimal, posting, type EntryType } from "../domain/posting";

type Event = {
  cooperativeId: string;
  actorId: string;
  source: string;
  kind: EntryType;
  amount: string;
  key: string;
  // Canonical command input, including any non-financial fields.
  command: string;
};

// Internal to authorised commands. The caller resolves the actor, validates the
// source and commits the business record in the same ReadCommitted transaction.
export async function post(tx: Prisma.TransactionClient, event: Event) {
  const { cooperativeId, actorId, source, kind, amount, key, command } = event;
  if (!/^[a-z0-9-]{1,80}$/.test(source) || !key.trim() || key.length > 128 || !command)
    throw Error("INVALID_REFERENCE");
  const requestHash = digest(key);
  const fingerprint = digest(JSON.stringify([source, amount, command]));
  await tx.$executeRaw`INSERT INTO Fund (cooperativeId) VALUES (${cooperativeId}) ON DUPLICATE KEY UPDATE cooperativeId=cooperativeId`;
  await tx.$queryRaw`SELECT cooperativeId FROM Fund WHERE cooperativeId=${cooperativeId} FOR UPDATE`;
  const prior = await tx.journal.findUnique({
    where: {
      cooperativeId_actorId_requestHash_kind: { cooperativeId, actorId, requestHash, kind },
    },
  });
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw Error("IDEMPOTENCY_CONFLICT");
    return prior;
  }
  const balance = await tx.fund.findUniqueOrThrow({ where: { cooperativeId } });
  const { debit, credit, next } = posting(
    {
      cash: cents(balance.cash.toFixed(2)),
      deposits: cents(balance.deposits.toFixed(2)),
      inventory: cents(balance.inventory.toFixed(2)),
      advances: cents(balance.advances.toFixed(2)),
    },
    kind,
    amount,
    amount,
  );
  const entry = await tx.journal.create({
    data: { cooperativeId, actorId, source, kind, amount, debit, credit, requestHash, fingerprint },
  });
  await tx.fund.update({
    where: { cooperativeId },
    data: {
      cash: decimal(next.cash),
      deposits: decimal(next.deposits),
      inventory: decimal(next.inventory),
      advances: decimal(next.advances),
    },
  });
  return entry;
}
