import { Prisma } from "@prisma/client";
import type { PaidLine } from "../domain/supply";
import { database } from "./database";

export function incomingQuery(scope: string, cursor: string | undefined, take: number) {
  // A settled cursor still anchors the next page. A foreign cursor matches nothing.
  const anchor = cursor
    ? Prisma.sql`JOIN PurchaseLine anchor
    ON anchor.cooperativeId = l.cooperativeId AND anchor.id = ${cursor}
    AND (l.createdAt > anchor.createdAt OR (l.createdAt = anchor.createdAt AND l.id > anchor.id))`
    : Prisma.empty;
  // Drive the bounded read from the queue index before joining supplier details.
  return Prisma.sql`
    SELECT /*+ JOIN_PREFIX(l) INDEX(l PurchaseLine_incoming_idx) */ l.id, j.source AS reference, a.username AS supplier, product.name AS product,
           product.grade, product.unit, l.quantity AS ordered, l.received, l.refunded
    FROM PurchaseLine l
    ${anchor}
    JOIN Purchase p ON p.cooperativeId=l.cooperativeId AND p.id=l.purchaseId
    JOIN Journal j ON j.cooperativeId=p.cooperativeId AND j.id=p.journalId
    JOIN Proposal pr ON pr.cooperativeId=p.cooperativeId AND pr.id=p.proposalId
    JOIN FarmerQuote q ON q.cooperativeId=pr.cooperativeId AND q.id=pr.quoteId
    JOIN Product product ON product.cooperativeId=q.cooperativeId AND product.id=q.productId
    JOIN Account a ON a.id=q.farmerId
    WHERE l.cooperativeId=${scope} AND l.received + l.refunded < l.quantity
      AND pr.state='PURCHASED' AND j.kind='purchase'
    ORDER BY l.createdAt, l.id LIMIT ${take}`;
}

export async function paidLines(scope: string, cursor: string | undefined, take: number) {
  return database.$queryRaw<PaidLine[]>(incomingQuery(scope, cursor, take));
}
