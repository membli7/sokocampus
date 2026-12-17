import { permits, type Principal } from "../domain/access";
import {
  catalogueDecision,
  validateCatalogue,
  type CatalogueChange,
  type ProductCard,
} from "../domain/catalogue";

type Saved = { productId: string; version: number; published: boolean };
type Outcome = Saved | string;
type Store = {
  lock: () => Promise<void>;
  replay: () => Promise<Outcome | null>;
  product: () => Promise<ProductCard | undefined>;
  save: (published: boolean) => Promise<Saved>;
};
export type CatalogueTransaction = (
  raw: string,
  change: CatalogueChange,
  run: (actor: Principal, store: Store) => Promise<Outcome>,
) => Promise<Outcome>;
export function catalogueWrites(transaction: CatalogueTransaction) {
  return (raw: string, change: CatalogueChange) =>
    transaction(raw, change, async (actor, store) => {
      if (
        !permits(
          actor,
          actor.cooperativeId,
          change.action === "details" ? "product.edit" : "price.set",
        )
      )
        return "DENIED";
      const error = validateCatalogue(change);
      if (error) return error;
      await store.lock();
      const prior = await store.replay();
      if (prior) return prior;
      const item = await store.product();
      if (!item) return "PRODUCT_NOT_FOUND";
      const decision = catalogueDecision(item, change);
      if (typeof decision === "string") return decision;
      return store.save(decision.published);
    });
}
export function catalogueReads(
  session: (raw: string) => Promise<Principal | null>,
  read: (scope: string) => Promise<ProductCard[]>,
) {
  return async (raw: string) => {
    const actor = await session(raw);
    if (!actor) return "SIGN_IN" as const;
    if (!permits(actor, actor.cooperativeId, "supply.read")) return "DENIED" as const;
    return read(actor.cooperativeId);
  };
}
