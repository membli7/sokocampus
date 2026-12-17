import { spawnSync } from "node:child_process";
import { linuxTools } from "./toolchain.js";
const tools = linuxTools();
const [subcommand, ...extra] = process.argv.slice(2);
const args = [subcommand, "--manifest-path", "backend/Cargo.toml", ...extra];
const run = tools
  ? spawnSync(
      "wsl.exe",
      [
        "--exec",
        "env",
        "CARGO_HOME=" + tools.cargoHome,
        "CARGO_TARGET_DIR=" + tools.target,
        "PATH=" + tools.bin + ":/usr/local/bin:/usr/bin:/bin",
        "cargo",
        ...args,
      ],
      { stdio: "inherit" },
    )
  : spawnSync("cargo", args, { stdio: "inherit" });
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
