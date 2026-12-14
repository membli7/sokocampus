import { spawnSync } from "node:child_process";
import { config } from "./config.ts";
const env = { ...process.env, ...config(process.argv[2]) };
function prisma(...args: string[]) {
  const run = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], {
    env,
    stdio: "inherit",
  });
  if (run.status !== 0) process.exit(run.status ?? 1);
}
switch (process.argv[3]) {
  case "migrate":
    prisma("migrate", "deploy");
    break;
  case "check":
    prisma("migrate", "status");
    prisma(
      "migrate",
      "diff",
      "--from-schema-datasource",
      "prisma/schema.prisma",
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--exit-code",
    );
    break;
  default:
    throw Error("Expected migrate or check");
}
