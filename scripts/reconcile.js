import { backend } from "./backend.js";
import { config } from "./config.js";

if (process.argv.length !== 2) throw Error("finance:reconcile only reads the local demo");
const child = backend("reconcile", { ...process.env, ...config("demo") });
child.on("exit", (code) => {
  process.exitCode = code ?? 2;
});
