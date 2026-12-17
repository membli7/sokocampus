import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const env = readFileSync(".env.example", "utf8")
  .replace("replace_with_receipt_key", randomBytes(32).toString("hex"))
  .replace(/replace_with_random_\w+/g, () => randomBytes(24).toString("hex"));
writeFileSync(".env", env, { flag: "wx", mode: 0o600 });
console.log("Created .env for local MySQL.");
