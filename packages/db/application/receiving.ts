import { permits, type Principal } from "../domain/access";
import { allocateGoods, type Goods, type GoodsResult, type PaidSource } from "../domain/receiving";

type Outcome = GoodsResult | string;
type Store = {
  lock: () => Promise<void>;
  replay: () => Promise<Outcome | null>;
  line: () => Promise<PaidSource | null>;
  duplicate: () => Promise<boolean>;
  review: (line: PaidSource) => string;
  save: (result: GoodsResult) => Promise<GoodsResult>;
};
export type ReceivingTransaction = (
  session: string,
  command: Goods,
  run: (actor: Principal, store: Store) => Promise<Outcome>,
) => Promise<Outcome>;
export function receiving(transaction: ReceivingTransaction) {
  return (session: string, command: Goods) =>
    transaction(session, command, async (actor, store) => {
      const action = command.operation === "receive" ? "stock.receive" : "supplier.refund";
      if (!permits(actor, actor.cooperativeId, action)) return "DENIED";
      if (
        !command.reference.trim() ||
        !command.key.trim() ||
        (command.operation === "receive" && command.rejected > 0 && !command.reason?.trim())
      )
        return "INVALID_INPUT";
      await store.lock();
      if (command.confirmation) {
        const previous = await store.replay();
        if (previous) return previous;
      }
      const line = await store.line();
      if (!line) return "LINE_NOT_FOUND";
      if (await store.duplicate()) return "DUPLICATE_REFERENCE";
      const plan = allocateGoods(line, command);
      if (typeof plan === "string") return plan;
      const confirmation = store.review(line);
      const result = { ...plan, confirmation };
      if (!command.confirmation) return result;
      if (command.confirmation !== confirmation) return "REVIEW_CHANGED";
      return store.save(result);
    });
}
