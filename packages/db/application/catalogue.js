import { permits } from "../domain/access.js";
import { catalogueDecision, validateCatalogue, } from "../domain/catalogue.js";
export function catalogueWrites(transaction) {
    return (raw, change) => transaction(raw, change, async (actor, store) => {
        if (!permits(actor, actor.cooperativeId, change.action === "details" ? "product.edit" : "price.set"))
            return "DENIED";
        const error = validateCatalogue(change);
        if (error)
            return error;
        await store.lock();
        const prior = await store.replay();
        if (prior)
            return prior;
        const item = await store.product();
        if (!item)
            return "PRODUCT_NOT_FOUND";
        const decision = catalogueDecision(item, change);
        if (typeof decision === "string")
            return decision;
        return store.save(decision.published);
    });
}
export function catalogueReads(session, read) {
    return async (raw) => {
        const actor = await session(raw);
        if (!actor)
            return "SIGN_IN";
        if (!permits(actor, actor.cooperativeId, "supply.read"))
            return "DENIED";
        return read(actor.cooperativeId);
    };
}
