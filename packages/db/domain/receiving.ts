import { cents, decimal } from "./posting";
import { outstanding } from "./supply";

export type Goods = {
  lineId: string;
  reference: string;
  key: string;
  confirmation?: string;
} & (
  | { operation: "receive"; accepted: number; rejected: number; reason?: string }
  | { operation: "refund"; quantity: number }
);

export type PaidSource = { ordered: number; received: number; refunded: number; totalCost: string };
export function allocateGoods(line: PaidSource, command: Goods) {
  const remaining = outstanding(line);
  const refund = command.operation === "refund";
  const units = refund ? command.quantity : command.accepted;
  const rejected = refund ? 0 : command.rejected;
  if (![units, rejected].every((n) => Number.isSafeInteger(n) && n >= 0) || units + rejected === 0)
    return "INVALID_QUANTITY";
  if (units + rejected > remaining) return "EXCEEDS_OUTSTANDING";
  const total = cents(line.totalCost),
    count = BigInt(line.ordered);
  // Receipt ranges grow from the front. Refund ranges grow from the back.
  const start = refund ? line.ordered - line.refunded - units : line.received;
  const extraCentUnits = Math.max(0, Math.min(units, Number(total % count) - start));
  const amount = BigInt(units) * (total / count) + BigInt(extraCentUnits);
  if (units && !amount) return "INVALID_COST";
  const outstandingUnits = remaining - units;
  const first = line.received + (refund ? 0 : units);
  const extras = Math.min(outstandingUnits, Math.max(0, Number(total % count) - first));
  return {
    amount: decimal(amount),
    extraCentUnits,
    outstanding: outstandingUnits,
    advance: decimal(BigInt(outstandingUnits) * (total / count) + BigInt(extras)),
  };
}
export type AllocationResult = Exclude<ReturnType<typeof allocateGoods>, string>;
export type GoodsResult = AllocationResult & {
  confirmation: string;
  recordId?: string;
  batchId?: string;
};
