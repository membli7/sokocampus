import { permits, type Principal } from "../domain/access";
import {
  checkCount,
  lossValue,
  type BatchState,
  type BatchView,
  type CostBasis,
  type CountCommand,
} from "../domain/counts";

export type StockResult = {
  countId: string;
  onHand: number;
  blocked: boolean;
  lossId?: string;
  cost?: string;
  units?: number;
};
type Outcome = StockResult | string;
type Store = {
  lock: () => Promise<void>;
  replay: () => Promise<Outcome | null>;
  batch: () => Promise<BatchState | undefined>;
  basis: () => Promise<CostBasis>;
  count: (blocked: boolean) => Promise<StockResult>;
  approve: (units: number, cost: string, evidence: string) => Promise<StockResult>;
};
export type StockTransaction = (
  raw: string,
  cmd: CountCommand,
  run: (actor: Principal, store: Store) => Promise<Outcome>,
) => Promise<Outcome>;
export function stockWrites(transaction: StockTransaction) {
  return (raw: string, cmd: CountCommand) =>
    transaction(raw, cmd, async (actor, store) => {
      if (
        !permits(
          actor,
          actor.cooperativeId,
          cmd.action === "count" ? "stock.count" : "loss.approve",
        )
      )
        return "DENIED";
      await store.lock();
      const prior = await store.replay();
      if (prior) return prior;
      const batch = await store.batch();
      if (!batch) return "BATCH_NOT_FOUND";
      if (cmd.action === "count") {
        const decision = checkCount(batch, cmd);
        if (typeof decision === "string") return decision;
        return store.count(decision.blocked);
      }
      if (cmd.version !== batch.version || batch.pending?.id !== cmd.countId)
        return "COUNT_CHANGED";
      const loss = lossValue(batch, await store.basis());
      if (typeof loss === "string") return loss;
      return store.approve(loss.units, loss.cost, batch.pending.reason);
    });
}
export function stockReads(
  session: (raw: string) => Promise<Principal | null>,
  read: (scope: string, cursor?: string) => Promise<BatchView[]>,
) {
  return async (raw: string, cursor?: string) => {
    const actor = await session(raw);
    if (!actor) return "SIGN_IN" as const;
    if (!permits(actor, actor.cooperativeId, "supply.read")) return "DENIED" as const;
    const rows = await read(actor.cooperativeId, cursor);
    return { items: rows.slice(0, 20), next: rows.length > 20 ? rows[19]?.id : undefined };
  };
}
