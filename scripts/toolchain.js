import { existsSync, readFileSync } from "node:fs";

export function linuxTools() {
  if (process.platform !== "win32" || !existsSync(".local/rust.json")) return null;
  const { bin, cargoHome, target } = JSON.parse(readFileSync(".local/rust.json", "utf8"));
  for (const value of [bin, cargoHome, target])
    if (typeof value !== "string" || !/^\/[\w./-]+$/.test(value))
      throw Error("Use absolute Linux paths in .local/rust.json");
  return { bin, cargoHome, target };
}
