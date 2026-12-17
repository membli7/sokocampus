import { database } from "./database.js";
import { campus, lockAccount, token, digest, resolveSession, matches, hashPassword, } from "./identity.js";
const select = { id: true, passwordHash: true };
export async function logout(raw) {
    await database.session.deleteMany({ where: { digest: digest(raw) } });
}
export async function issueSession(account, raw) {
    const value = token();
    return database.$transaction(async (tx) => {
        await lockAccount(tx, account.id);
        const active = await tx.account.findFirst({
            where: {
                id: account.id,
                passwordHash: account.passwordHash,
                memberships: { some: { cooperativeId: campus, active: true, grants: { some: {} } } },
            },
            select: { id: true },
        });
        if (!active)
            return null;
        await tx.session.deleteMany({
            where: { OR: [{ digest: digest(raw) }, { expiresAt: { lte: new Date() } }] },
        });
        await tx.session.create({
            data: {
                digest: digest(value),
                accountId: account.id,
                expiresAt: new Date(Date.now() + 28800000),
            },
        });
        return value;
    });
}
export const credentialStore = {
    session: resolveSession,
    find: (username) => database.account.findUnique({ where: { username }, select }),
    byId: (id) => database.account.findUnique({ where: { id }, select }),
    verify: matches,
    hash: hashPassword,
    issue: issueSession,
    replace: (id, raw, passwordHash) => database.$transaction(async (tx) => {
        await lockAccount(tx, id);
        const actor = await resolveSession(raw, tx);
        if (!actor || actor.id !== id)
            return false;
        await tx.account.update({ where: { id }, data: { passwordHash } });
        await tx.session.deleteMany({ where: { accountId: id } });
        await tx.identityAudit.create({
            data: { actor: id, subject: actor.username, action: "password" },
        });
        return true;
    }),
};
