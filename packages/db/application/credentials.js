import { permits } from "../domain/access.js";
export function credentials(store) {
    return {
        async login(username, password, raw) {
            const account = await store.find(username);
            const local = account && !account.passwordHash.startsWith("google:");
            const valid = await store.verify(password, local ? account.passwordHash : undefined);
            return local && valid ? store.issue(account, raw) : null;
        },
        async change(id, raw, password, next) {
            const actor = await store.session(raw);
            if (!actor || !permits(actor, actor.cooperativeId, "password.change", id))
                return "SIGN_IN";
            const account = await store.byId(id);
            if (!account ||
                account.passwordHash.startsWith("google:") ||
                !(await store.verify(password, account.passwordHash)))
                return "CURRENT_PASSWORD";
            if (password === next)
                return "NEW_PASSWORD";
            return (await store.replace(id, raw, await store.hash(next))) ? "OK" : "SIGN_IN";
        },
    };
}
