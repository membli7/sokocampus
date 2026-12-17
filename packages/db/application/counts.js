import { permits } from "../domain/access.js";
import { checkCount, lossValue, } from "../domain/counts.js";
export function stockWrites(transaction) {
    return (raw, cmd) => transaction(raw, cmd, async (actor, store) => {
        if (!permits(actor, actor.cooperativeId, cmd.action === "count" ? "stock.count" : "loss.approve"))
            return "DENIED";
        await store.lock();
        const prior = await store.replay();
        if (prior)
            return prior;
        const batch = await store.batch();
        if (!batch)
            return "BATCH_NOT_FOUND";
        if (cmd.action === "count") {
            const decision = checkCount(batch, cmd);
            if (typeof decision === "string")
                return decision;
            return store.count(decision.blocked);
        }
        if (cmd.version !== batch.version || batch.pending?.id !== cmd.countId)
            return "COUNT_CHANGED";
        const loss = lossValue(batch, await store.basis());
        if (typeof loss === "string")
            return loss;
        return store.approve(loss.units, loss.cost, batch.pending.reason);
    });
}
export function stockReads(session, read) {
    return async (raw, cursor) => {
        const actor = await session(raw);
        if (!actor)
            return "SIGN_IN";
        if (!permits(actor, actor.cooperativeId, "supply.read"))
            return "DENIED";
        const rows = await read(actor.cooperativeId, cursor);
        return { items: rows.slice(0, 20), next: rows.length > 20 ? rows[19]?.id : undefined };
    };
}
