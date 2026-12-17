import type { Prisma } from "@prisma/client";
import { database } from "./database";

type Row = {
  id: string;
  name: string;
  grade: string;
  unit: string;
  farmLabel: string | null;
  photoPath: string | null;
  price: Prisma.Decimal;
  available: Prisma.Decimal;
};

export async function publishedStock(
  cooperativeId: string,
  tx: Prisma.TransactionClient = database,
) {
  const rows = await tx.$queryRaw<Row[]>`
    SELECT l.id, COALESCE(product.marketName,product.name) AS name, COALESCE(product.marketGrade,product.grade) AS grade, COALESCE(product.marketUnit,product.unit) AS unit, product.farmLabel, product.photoPath, l.price,
           SUM(b.onHand - b.reserved) AS available
    FROM Listing l
    JOIN Product product ON product.cooperativeId=l.cooperativeId AND product.id=l.productId
    JOIN FarmerQuote q ON q.cooperativeId=l.cooperativeId AND q.productId=l.productId
    JOIN Proposal pr ON pr.cooperativeId=q.cooperativeId AND pr.quoteId=q.id
    JOIN Purchase p ON p.cooperativeId=pr.cooperativeId AND p.proposalId=pr.id
    JOIN PurchaseLine pl ON pl.cooperativeId=p.cooperativeId AND pl.purchaseId=p.id
    JOIN Delivery d ON d.cooperativeId=pl.cooperativeId AND d.lineId=pl.id
    JOIN Batch b ON b.cooperativeId=d.cooperativeId AND b.deliveryId=d.id
    WHERE l.cooperativeId=${cooperativeId} AND l.published=1 AND l.price>0
      AND pr.state='PURCHASED' AND d.accepted>0 AND b.quantity=d.accepted AND b.blocked=0
    GROUP BY l.id, product.cooperativeId,product.id,l.price
    ORDER BY name, grade, unit, l.id`;
  return rows.map(({ farmLabel, photoPath, price, available, ...item }) => {
    const count = available.toNumber();
    if (!Number.isSafeInteger(count) || count < 0) throw Error("INVALID_STOCK");
    return {
      ...item,
      ...(farmLabel ? { farm: farmLabel } : {}),
      price: price.toFixed(2),
      available: count,
      ...(photoPath && /^\/produce\/[a-z0-9_-]+\.(jpg|jpeg|webp|png)$/i.test(photoPath)
        ? { photo: photoPath }
        : {}),
    };
  });
}
