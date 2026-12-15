import { disconnect, heartbeat, heartbeatIntervalMs } from "@soko/db";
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
  if (!stopped) timer = setTimeout(tick, heartbeatIntervalMs);
}
function close() {
  stopped = true;
  clearTimeout(timer);
  void disconnect();
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
void tick();
