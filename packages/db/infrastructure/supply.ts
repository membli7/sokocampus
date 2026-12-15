import { database } from "./database";
export async function paidLines(cooperativeId: string) {
  const rows = await database.purchaseLine.findMany({
    where: {
      cooperativeId: cooperativeId,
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
  return rows.map(({ id, quantity, received, refunded, purchase }) => {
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
    };
  });
}
