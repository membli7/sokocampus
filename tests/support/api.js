import { backend } from "../../scripts/backend.js";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

export async function createApi(keys, clock, environment = process.env) {
  const env = {
    ...environment,
    API_PORT: "0",
    ...(clock ? { SOKO_TEST_NOW: String(clock) } : {}),
    WEB_PORT: environment.WEB_PORT || "3100",
    SOKO_FIXTURE_JWKS: JSON.stringify(keys),
  };
  const db = new URL(env.DATABASE_URL);
  if (
    db.protocol !== "mysql:" ||
    db.hostname !== "127.0.0.1" ||
    db.pathname !== "/soko_integration"
  )
    throw Error("Expected disposable integration database");
  const child = backend("api", env, ["ignore", "pipe", "inherit"]);
  const lines = createInterface({ input: child.stdout });
  let base;
  try {
    const [first] = await Promise.race([
      once(lines, "line"),
      once(child, "exit").then(() => {
        throw Error("API exited during startup");
      }),
    ]);
    base = `http://127.0.0.1:${JSON.parse(first).listening}`;
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/api/v1/health/live`)).ok) break;
      } catch {}
      if (i === 59) throw Error("API not reachable");
      await delay(100);
    }
  } catch (error) {
    child.kill();
    throw error;
  }
  return {
    schema: JSON.parse(readFileSync("packages/client/openapi.json", "utf8")),
    app: {
      getHttpServer: () => base,
      async close() {
        lines.close();
        if (child.exitCode === null) {
          const exited = once(child, "exit");
          child.kill();
          await exited;
        }
      },
    },
  };
}
