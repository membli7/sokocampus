export type PaidLine = {
  id: string;
  reference: string;
  supplier: string;
  product: string;
  grade: string;
  unit: string;
  ordered: number;
  received: number;
  refunded: number;
};
export function outstanding(line: Pick<PaidLine, "ordered" | "received" | "refunded">) {
  const { ordered, received, refunded } = line;
  if (
    ![ordered, received, refunded].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    ordered === 0 ||
    received + refunded > ordered
  )
    throw Error("INVALID_SUPPLY_QUANTITY");
  return ordered - received - refunded;
}
