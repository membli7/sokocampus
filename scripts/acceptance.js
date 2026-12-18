import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { PrismaClient } from "@prisma/client";
import { config } from "./config.js";

const projects = process.argv.slice(2);
if (
  projects.some((p) => !["phone", "desktop", "review", "zoom"].includes(p)) ||
  process.env.SOKO_ACCEPTANCE_DB
)
  throw Error("Select phone, desktop, review or zoom");
const url = new URL(config("e2e").DATABASE_URL);
url.username = "root";
url.password = parseEnv(readFileSync(".env", "utf8")).MYSQL_ROOT_PASSWORD;
url.pathname = "/information_schema";
const admin = new PrismaClient({ datasourceUrl: url.href });
async function run(project) {
  // No caller-supplied identifier and no IF NOT EXISTS. Cleanup only follows a successful CREATE.
  const name = "sokoaccept" + randomBytes(12).toString("hex");
  const env = { ...process.env, SOKO_ACCEPTANCE_DB: name };
  function execute(...args) {
    const child = spawnSync(process.execPath, args, { env, stdio: "inherit" });
    if (child.status !== 0) throw Error("Acceptance check failed");
  }
  await admin.$executeRawUnsafe("CREATE DATABASE " + name);
  let granted = false;
  try {
    await admin.$executeRawUnsafe("GRANT ALL ON " + name + ".* TO 'soko'@'%'");
    granted = true;
    execute("scripts/database.js", "e2e", "migrate");
    execute("scripts/database.js", "e2e", "check");
    execute(
      "node_modules/@playwright/test/cli.js",
      "test",
      "--config=acceptance.config.js",
      "--project=" + project,
    );
  } finally {
    try {
      if (granted) await admin.$executeRawUnsafe("REVOKE ALL ON " + name + ".* FROM 'soko'@'%'");
    } finally {
      await admin.$executeRawUnsafe("DROP DATABASE " + name);
    }
  }
}
try {
  for (const project of projects.length ? projects : ["phone", "desktop"]) await run(project);
} catch (error) {
  console.error(
    "Acceptance failed. Check local MySQL permissions, migrations and the browser results.",
    error.code ?? "",
  );
  process.exitCode = 1;
} finally {
  await admin.$disconnect();
}
