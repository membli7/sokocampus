import { linuxTools } from "./toolchain.js";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

// The API and worker run as separate executables. Only these children receive MySQL settings.
export function backend(name, env, stdio = "inherit") {
  const tools = linuxTools();
  const dir = tools ? tools.target + "/debug" : null;
  if (process.platform === "win32" && dir) {
    const forward = [
      "DATABASE_URL",
      "API_PORT",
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
