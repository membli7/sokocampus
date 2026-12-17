import { userInfo } from "node:os";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { config } from "./config.js";
async function run() {
    const [target, action, username, roleList, ...rest] = process.argv.slice(2);
    if (target !== "soko_demo" || rest.length)
        throw Error("Select soko_demo");
    process.env.DATABASE_URL = config("demo").DATABASE_URL;
    const { database, seed, manage, Role, token, supplyFixture, campus } = await import("@soko/db");
    const actor = "local/" + userInfo().username;
    try {
        const [row] = await database.$queryRaw `SELECT DATABASE() AS name`;
        if (row?.name !== target)
            throw Error("Wrong database");
        if (action === "supply" && !username) {
            const line = await supplyFixture(campus, "treasurer", actor);
            const fund = await database.fund.findUniqueOrThrow({ where: { cooperativeId: campus } });
            console.log({
                line,
                cash: fund.cash.toFixed(2),
                advances: fund.advances.toFixed(2),
                inventory: fund.inventory.toFixed(2),
            });
        }
        else if (action === "seed" && !username) {
            mkdirSync(".local", { recursive: true });
            const path = ".local/demo-password";
            if (!existsSync(path))
                writeFileSync(path, token().slice(0, 24), { flag: "wx", mode: 0o600 });
            const added = await seed(actor, readFileSync(path, "utf8").trim());
            console.log({
                added,
                accounts: await database.account.count(),
                memberships: await database.membership.count(),
                roles: await database.roleGrant.count(),
            });
        }
        else if (action === "reset" && username === "--erase-disposable-identities" && !roleList) {
            await database.$transaction(async (tx) => {
                const tables = await tx.$queryRaw `
          SELECT TABLE_NAME AS name FROM information_schema.tables
          WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) IN ('journal', 'fund')`;
                if (tables.length) {
                    if (tables.length !== 2 || (await tx.journal.count()))
                        throw Error("Check ledger migrations and preserve financial history");
                    await tx.fund.deleteMany({
                        where: { cash: 0, deposits: 0, advances: 0, inventory: 0 },
                    });
                    if (await tx.fund.count())
                        throw Error("Preserve nonzero balances");
                }
                await tx.session.deleteMany();
                await tx.roleGrant.deleteMany();
                await tx.membership.deleteMany();
                await tx.account.deleteMany();
                await tx.cooperative.deleteMany();
                await tx.identityAudit.create({ data: { actor, action: "reset", subject: target } });
            });
            rmSync(".local/demo-password", { force: true });
            console.log({
                database: target,
                accounts: await database.account.count(),
                memberships: await database.membership.count(),
                sessions: await database.session.count(),
                grants: await database.roleGrant.count(),
                cooperatives: await database.cooperative.count(),
            });
        }
        else {
            if (!username || !["create", "roles", "recover", "suspend", "resume"].includes(action ?? ""))
                throw Error("Invalid command");
            const roles = Object.values(Role).filter((role) => roleList?.split(",").includes(role));
            if ((roleList && roles.length !== roleList.split(",").length) ||
                Boolean(roleList) !== ["create", "roles"].includes(action ?? ""))
                throw Error("Invalid roles");
            await manage(actor, action ?? "", username, roles, process.env.SOKO_DEMO_PASSWORD);
        }
    }
    finally {
        await database.$disconnect();
    }
}
run().catch((error) => {
    console.error(error instanceof Error && error.message === "SUPPLY_FIXTURE_CONFLICT"
        ? "SUPPLY_FIXTURE_CONFLICT. Existing records do not match cases A and B. Review the opening contribution and paid supply order. No records changed."
        : "Demo command failed. Check the local database, account, roles and password requirements in docs/identity.md.");
    process.exitCode = 1;
});
