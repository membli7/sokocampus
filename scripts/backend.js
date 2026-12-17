import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { linuxTools } from "./toolchain.js";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

// The API and worker run as separate executables. Only these children receive MySQL settings.
export function backend(name, env, stdio = "inherit") {
  if (name === "api") {
    const key = env.RECEIPT_KEY ?? parseEnv(readFileSync(".env", "utf8")).RECEIPT_KEY;
    if (!/^[a-f0-9]{64}$/.test(key))
      throw Error("Run pnpm receipt:key on the local demo before starting the API.");
    env = { ...env, RECEIPT_KEY: key };
  }
  const tools = linuxTools();
  const dir = tools ? tools.target + "/debug" : null;
  if (process.platform === "win32" && dir) {
    const forward = [
      "DATABASE_URL",
      "API_PORT",
      ...(name === "reconcile" && env.SOKO_TEST_SCOPE ? ["SOKO_TEST_SCOPE"] : []),
      ...(name === "worker" && env.SOKO_TEST_CRASH_JOB ? ["SOKO_TEST_CRASH_JOB"] : []),
      ...(env.SOKO_TEST_NOW ? ["SOKO_TEST_NOW"] : []),
      ...(name === "api" ? ["RECEIPT_KEY"] : []),
      ...(env.SOKO_JOB ? ["SOKO_JOB"] : []),
      "WEB_PORT",
      "GOOGLE_CLIENT_ID",
      "NODE_ENV",
      "SOKO_FIXTURE_JWKS",
    ];
    return spawn("wsl.exe", ["--exec", dir + "/" + name], {
      stdio,
      env: { ...env, WSLENV: [...forward, env.WSLENV].filter(Boolean).join(":") },
    });
  }
  const file = resolve(
    env.CARGO_TARGET_DIR || "backend/target",
    "debug",
    name + (process.platform === "win32" ? ".exe" : ""),
  );
  return spawn(file, [], { env, stdio });
}
