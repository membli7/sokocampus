import { cents, decimal } from "./posting";

type Base = { batchId: string; version: number; key: string };
export type CountCommand = Base &
  (
    | { action: "count"; observed: number; spoiled: number; reason: string; expected: number }
    | { action: "approve"; countId: string }
  );
export type Evidence = {
  id: string;
  expected: number;
  observed: number;
  spoiled: number;
  reason: string;
  createdAt: string;
};
export type BatchState = {
  id: string;
  version: number;
  onHand: number;
  reserved: number;
  activeHold?: boolean;
  blocked: boolean;
  pending?: Evidence;
};
export type BatchView = BatchState & {
  name: string;
  unit: string;
  reference: string;
  createdAt: string;
  lossCost?: string;
  issue?: string;
};
export type CostBasis = {
  quantity: number;
  totalCost: string;
  extraCentUnits: number;
  removed: number;
  removedCost: string;
};

export function checkCount(batch: BatchState, cmd: Extract<CountCommand, { action: "count" }>) {
  if (batch.version !== cmd.version || batch.onHand !== cmd.expected) return "COUNT_CHANGED";
  if (
    ![cmd.observed, cmd.spoiled].every((n) => Number.isInteger(n) && n >= 0 && n <= 2147483647) ||
    cmd.spoiled > cmd.observed
  )
    return "INVALID_QUANTITY";
  const blocked = cmd.observed !== batch.onHand || cmd.spoiled > 0;
  if ((blocked || batch.blocked) && !cmd.reason.trim()) return "EVIDENCE_REQUIRED";
  if (batch.blocked && !batch.pending) return "REVIEW_REQUIRED";
  return { blocked };
}

export function lossUnits(batch: BatchState) {
  const evidence = batch.pending;
  if (!batch.blocked || !evidence || evidence.expected !== batch.onHand || !evidence.reason.trim())
    return "COUNT_CHANGED";
  if (evidence.observed > batch.onHand) return "SURPLUS";
  if (batch.reserved > 0 || batch.activeHold) return "RESERVED";
  const units = batch.onHand - evidence.observed + evidence.spoiled;
  if (units <= 0 || units > batch.onHand) return "COUNT_CHANGED";
  return units;
}

// Derive the remaining extra-cent units from immutable receipt and removal costs.
// Reserve/release movements never change physical stock or its carrying value.
export function lossValue(batch: BatchState, basis: CostBasis) {
  const units = lossUnits(batch);
  if (typeof units === "string") return units;
  const { quantity, extraCentUnits, removed } = basis;
  const total = cents(basis.totalCost),
    extras = BigInt(extraCentUnits);
  if (
    quantity <= 0 ||
    quantity - removed !== batch.onHand ||
    total < extras ||
    (total - extras) % BigInt(quantity) !== 0n
  )
    return "COST_MISMATCH";
  const base = (total - extras) / BigInt(quantity);
  const left = total - cents(basis.removedCost) - base * BigInt(batch.onHand);
  if (left < 0n || left > extras || left > BigInt(batch.onHand) || extras - left > BigInt(removed))
    return "COST_MISMATCH";
  const cost = base * BigInt(units) + BigInt(Math.min(Number(left), units));
  if (cost <= 0n) return "COST_MISMATCH";
  return { units, cost: decimal(cost) };
}
