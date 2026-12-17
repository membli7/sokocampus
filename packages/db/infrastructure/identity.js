import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { Role } from "@prisma/client";
import { database } from "./database.js";
import { validName, validPassword } from "../domain/identity.js";
export { Role };
export const campus = "campus";
export const token = () => randomBytes(32).toString("hex");
export const digest = (value) => createHash("sha256").update(value).digest("hex");
function key(value, salt) {
    return new Promise((resolve, reject) => scrypt(value, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (err, data) => err ? reject(err) : resolve(data)));
}
export async function hashPassword(value) {
    if (!validPassword(value))
        throw Error("Use 12 to 128 characters");
    const salt = token().slice(0, 32);
    return salt + ":" + (await key(value, salt)).toString("hex");
}
export async function matches(value, hash) {
    const [salt, expected] = hash && /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(hash) ? hash.split(":") : [];
    const actual = await key(value, salt ?? token());
    return !!expected && timingSafeEqual(actual, Buffer.from(expected, "hex"));
}
export async function lockAccount(tx, id) {
    await tx.$queryRaw `SELECT id FROM Account WHERE id=${id} FOR UPDATE`;
}
export async function resolveSession(raw, tx = database) {
    if (!/^[a-f0-9]{64}$/.test(raw))
        return null;
    const session = await tx.session.findFirst({
        where: { digest: digest(raw), expiresAt: { gt: new Date() } },
        select: {
            account: {
                select: {
                    id: true,
                    username: true,
                    memberships: {
                        where: { active: true, cooperativeId: campus },
                        select: { cooperativeId: true, grants: { select: { role: true } } },
                    },
                },
            },
        },
    });
    const account = session?.account;
    const membership = account?.memberships[0];
    if (!account || !membership?.grants.length)
        return null;
    return {
        id: account.id,
        username: account.username,
        cooperativeId: membership.cooperativeId,
        roles: membership.grants.map((g) => g.role),
    };
}
export const fixtures = {
    buyer: ["BUYER"],
    treasurer: ["TREASURER"],
    staff: ["STAFF"],
};
export async function seed(actor, password) {
    let added = 0;
    for (const [username, roles] of Object.entries(fixtures)) {
        if (await database.account.findUnique({ where: { username } }))
            continue;
        await manage(actor, "create", username, roles, password);
        added++;
    }
    return added;
}
export async function manage(actor, action, username, roles = [], password = "") {
    if (!validName(username) || !actor)
        throw Error("Invalid account or operator");
    if (username.startsWith("google-") && ["create", "recover"].includes(action))
        throw Error("Reserved identity");
    const passwordHash = ["create", "recover"].includes(action) ? await hashPassword(password) : "";
    await database.$transaction(async (tx) => {
        if (action === "create") {
            if (!roles.length)
                throw Error("Select roles");
            await tx.account.create({
                data: {
                    username,
                    passwordHash,
                    memberships: {
                        create: {
                            cooperative: { connectOrCreate: { where: { id: campus }, create: { id: campus } } },
                            grants: { create: roles.map((role) => ({ role })) },
                        },
                    },
                },
            });
        }
        else {
            const { id: accountId } = await tx.account.findFirstOrThrow({
                where: { username, memberships: { some: { cooperativeId: campus } } },
            });
            await lockAccount(tx, accountId);
            const ids = { accountId, cooperativeId: campus };
            if (action === "roles" && roles.length) {
                await tx.roleGrant.deleteMany({ where: ids });
                await tx.roleGrant.createMany({ data: roles.map((role) => ({ ...ids, role })) });
            }
            else if (action === "suspend" || action === "resume") {
                await tx.membership.update({
                    where: { accountId_cooperativeId: ids },
                    data: { active: action === "resume" },
                });
            }
            else if (action === "recover") {
                await tx.account.update({ where: { id: accountId }, data: { passwordHash } });
            }
            else
                throw Error("Invalid operation");
            await tx.session.deleteMany({ where: { accountId } });
        }
        await tx.identityAudit.create({
            data: { actor, subject: username, action: [action, ...roles].join(" ") },
        });
    });
}
export async function registerBuyer(username, password) {
    if (Object.hasOwn(fixtures, username) || username.startsWith("google-"))
        return false;
    try {
        await manage("self-registration", "create", username, ["BUYER"], password);
        return true;
    }
    catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002")
            return false;
        throw error;
    }
}
// The reserved name is derived only from a verified Google subject. Never link by email.
export async function googleBuyer(subject) {
    const fingerprint = digest("accounts.google.com:" + subject);
    const username = "google-" + fingerprint.slice(0, 32);
    const passwordHash = "google:" + fingerprint;
    const find = () => database.account.findUnique({ where: { username } });
    let account = await find();
    if (!account) {
        try {
            account = await database.$transaction(async (tx) => {
                const created = await tx.account.create({
                    data: {
                        username,
                        passwordHash,
                        memberships: {
                            create: {
                                cooperative: { connectOrCreate: { where: { id: campus }, create: { id: campus } } },
                                grants: { create: { role: "BUYER" } },
                            },
                        },
                    },
                });
                await tx.identityAudit.create({
                    data: { actor: created.id, subject: username, action: "google signup BUYER" },
                });
                return created;
            });
        }
        catch (error) {
            if (!(error instanceof Error && "code" in error && error.code === "P2002"))
                throw error;
            account = await find();
        }
    }
    return account?.passwordHash === passwordHash ? account : null;
}
