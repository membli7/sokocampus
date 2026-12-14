import { database, heartbeat } from "@soko/db";
import { randomUUID } from "node:crypto";
let stopped = false;
let timer: NodeJS.Timeout | undefined;
async function tick() {
  const start = performance.now();
  let outcome = "ok";
  try {
    await heartbeat();
  } catch {
    outcome = "unavailable";
  }
  console.log(
    JSON.stringify({
      jobId: randomUUID(),
      operation: "heartbeat",
      outcome,
      durationMs: Math.round(performance.now() - start),
    }),
  );
  if (!stopped) timer = setTimeout(tick, 15000);
}
function close() {
  stopped = true;
  clearTimeout(timer);
  void database.$disconnect();
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
void tick();
