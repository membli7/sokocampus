import { randomBytes } from "node:crypto";
import { readFileSync, appendFileSync } from "node:fs";
import { parseEnv } from "node:util";
const current = parseEnv(readFileSync(".env", "utf8"));
if (Object.hasOwn(current, "RECEIPT_KEY")) {
  if (!/^[a-f0-9]{64}$/.test(current.RECEIPT_KEY))
    throw Error("Restore the original RECEIPT_KEY in .env");
  console.log("Existing receipt key retained.");
} else {
  appendFileSync(".env", "\nRECEIPT_KEY=" + randomBytes(32).toString("hex") + "\n");
  console.log("Generated a local receipt key. Keep .env private and backed up.");
}
