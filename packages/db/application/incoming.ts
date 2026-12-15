import { outstanding, type PaidLine } from "../domain/supply";
type Ports = {
  session: (raw: string) => Promise<{ cooperativeId: string; roles: readonly string[] } | null>;
  paidLines: (scope: string) => Promise<PaidLine[]>;
};
export function listIncoming({ session, paidLines }: Ports) {
  return async (raw: string) => {
    const actor = await session(raw);
    if (!actor) return "SIGN_IN" as const;
    if (!actor.roles.some((r) => r === "STAFF" || r === "TREASURER")) return "DENIED" as const;
    const rows = await paidLines(actor.cooperativeId);
    return rows
      .map((line) => ({ ...line, outstanding: outstanding(line) }))
      .filter((line) => line.outstanding > 0);
  };
}
