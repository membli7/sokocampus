import { permits, type Principal } from "../domain/access";
import { outstanding, type PaidLine } from "../domain/supply";
type Ports = {
  session: (raw: string) => Promise<Principal | null>;
  paidLines: (scope: string, cursor: string | undefined, take: number) => Promise<PaidLine[]>;
};
const pageSize = 20;
export function listIncoming({ session, paidLines }: Ports) {
  return async (raw: string, cursor?: unknown) => {
    const actor = await session(raw);
    if (!actor) return "SIGN_IN" as const;
    if (!permits(actor, actor.cooperativeId, "supply.read")) return "DENIED" as const;
    if (
      cursor !== undefined &&
      (typeof cursor !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(cursor))
    )
      return "INVALID_CURSOR" as const;
    const rows = await paidLines(actor.cooperativeId, cursor, pageSize + 1);
    const items = rows
      .slice(0, pageSize)
      .map((line) => ({ ...line, outstanding: outstanding(line) }))
      .filter((line) => line.outstanding > 0);
    return { items, next: rows.length > pageSize ? items.at(-1)?.id : undefined };
  };
}
