import { permits } from "../domain/access.js";
import { outstanding } from "../domain/supply.js";
const pageSize = 20;
export function listIncoming({ session, paidLines }) {
    return async (raw, cursor) => {
        const actor = await session(raw);
        if (!actor)
            return "SIGN_IN";
        if (!permits(actor, actor.cooperativeId, "supply.read"))
            return "DENIED";
        if (cursor !== undefined &&
            (typeof cursor !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(cursor)))
            return "INVALID_CURSOR";
        const rows = await paidLines(actor.cooperativeId, cursor, pageSize + 1);
        const items = rows
            .slice(0, pageSize)
            .map((line) => ({ ...line, outstanding: outstanding(line) }))
            .filter((line) => line.outstanding > 0);
        return { items, next: rows.length > pageSize ? items.at(-1)?.id : undefined };
    };
}
