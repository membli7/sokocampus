import { backend } from "../../scripts/backend.js";
import { config } from "../../scripts/config.js";
import { once } from "node:events";

export async function reconcile(expectedExit = 0, scope = "campus", target = "integration") {
  const child = backend(
    "reconcile",
    { ...process.env, ...config(target), SOKO_TEST_SCOPE: scope },
    ["ignore", "pipe", "inherit"],
  );
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  const [code] = await once(child, "close");
  if (code !== expectedExit) throw Error(`Reconciliation exited ${code} ${output}`);
  return JSON.parse(output);
}
