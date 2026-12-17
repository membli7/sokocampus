import { backend } from "./backend.js";
import { config } from "./config.js";
const [, , target, mode, id, ...extra] = process.argv;
if (
  !["demo", "integration", "e2e"].includes(target) ||
  extra.length ||
  !((mode === "once" && !id) || (mode === "replay" && /^[a-f0-9-]{36}$/.test(id)))
)
  throw Error("Use jobs <demo|integration|e2e> once or replay <job UUID>");
const child = backend("worker", { ...process.env, ...config(target), SOKO_JOB: id || "once" });
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
