import { Prisma } from "@prisma/client";
import type { CatalogueTransaction } from "../application/catalogue";
import type { ProductCard } from "../domain/catalogue";
import { database } from "./database";
import { digest, lockAccount, resolveSession } from "./identity";

type Row = Omit<ProductCard, "available" | "reserved" | "onHand" | "price" | "published"> & {
  available: Prisma.Decimal;
  reserved: Prisma.Decimal;
  onHand: Prisma.Decimal;
  price: Prisma.Decimal | null;
  published: number | bigint | null;
};

export function catalogueQuery(scope: string, id?: string) {
  return Prisma.sql`
 SELECT t.id, COALESCE(t.marketName,t.name) AS name, COALESCE(t.marketGrade,t.grade) AS grade,
 COALESCE(t.marketUnit,t.unit) AS unit, COALESCE(t.farmLabel,'') AS farm,
 COALESCE(t.photoPath,'') AS photo, t.catalogueVersion AS version, l.price, l.published,
 SUM(b.onHand) AS onHand, SUM(b.reserved) AS reserved,
 SUM(IF(b.blocked,0,b.onHand-b.reserved)) AS available
 FROM Product t
 JOIN FarmerQuote q ON q.cooperativeId=t.cooperativeId AND q.productId=t.id
 JOIN Proposal pr ON pr.cooperativeId=q.cooperativeId AND pr.quoteId=q.id AND pr.state='PURCHASED'
 JOIN Purchase p ON p.cooperativeId=pr.cooperativeId AND p.proposalId=pr.id
 JOIN PurchaseLine pl ON pl.cooperativeId=p.cooperativeId AND pl.purchaseId=p.id
 JOIN Delivery d ON d.cooperativeId=pl.cooperativeId AND d.lineId=pl.id AND d.accepted>0
 JOIN Batch b ON b.cooperativeId=d.cooperativeId AND b.deliveryId=d.id AND b.quantity=d.accepted
 LEFT JOIN Listing l ON l.cooperativeId=t.cooperativeId AND l.productId=t.id
 WHERE t.cooperativeId=${scope} ${id ? Prisma.sql`AND t.id=${id}` : Prisma.empty}
 GROUP BY t.cooperativeId,t.id,l.id,l.price,l.published
 ORDER BY name,grade,unit,t.id`;
}

export async function productCards(
  scope: string,
  tx: Prisma.TransactionClient = database,
  id?: string,
): Promise<ProductCard[]> {
  const rows = await tx.$queryRaw<Row[]>(catalogueQuery(scope, id));
  return rows.map(({ price, published, available, reserved, onHand, ...card }) => ({
    ...card,
    price: price?.toFixed(2) ?? null,
    published: !!published,
    available: available.toNumber(),
    onHand: onHand.toNumber(),
    reserved: reserved.toNumber(),
  }));
}

export const catalogueTransaction: CatalogueTransaction = (raw, change, run) =>
  database.$transaction(
    async (tx) => {
      const initial = await resolveSession(raw, tx);
      if (!initial) return "SIGN_IN";
      await lockAccount(tx, initial.id);
      const actor = await resolveSession(raw, tx);
      if (!actor || actor.id !== initial.id) return "SIGN_IN";
      const { id: actorId, cooperativeId } = actor;
      const { productId, key, action } = change;
      const identity = {
        cooperativeId,
        actorId,
        operation: "catalogue-" + action,
        keyHash: digest(key),
      };
      const fingerprint = digest(JSON.stringify(change));
      const where = { cooperativeId_productId: { cooperativeId, productId } };
      return run(actor, {
        async lock() {
          await tx.$queryRaw`SELECT id FROM Product WHERE cooperativeId=${cooperativeId} AND id=${productId} FOR UPDATE`;
        },
        async replay() {
          const prior = await tx.commandResult.findUnique({
            where: { cooperativeId_actorId_operation_keyHash: identity },
          });
          if (!prior) return null;
          if (prior.fingerprint !== fingerprint) return "IDEMPOTENCY_CONFLICT";
          return prior.outcome as { productId: string; version: number; published: boolean };
        },
        async product() {
          return (await productCards(cooperativeId, tx, productId))[0];
        },
        async save(published) {
          const product = await tx.product.update({
            where: { cooperativeId_id: { cooperativeId, id: productId } },
            data: {
              catalogueVersion: { increment: 1 },
              ...(change.action === "details"
                ? {
                    marketName: change.name,
                    marketGrade: change.grade,
                    marketUnit: change.unit,
                    farmLabel: change.farm,
                    photoPath: change.photo || null,
                  }
                : {}),
            },
          });
          if (change.action === "price") {
            const terms = { price: change.price, pricedById: actorId, published };
            await tx.listing.upsert({
              where,
              create: { cooperativeId, productId, ...terms },
              update: terms,
            });
          } else if (!published) {
            await tx.listing.updateMany({
              where: { cooperativeId, productId, published: true },
              data: { published: false },
            });
          }
          const result = { productId, version: product.catalogueVersion, published };
          await tx.commandResult.create({ data: { ...identity, fingerprint, outcome: result } });
          return result;
        },
      });
    },
    { isolationLevel: "ReadCommitted" },
  );
