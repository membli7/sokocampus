import { backend } from "./backend.js";
import { spawn } from "node:child_process";
import { config } from "./config.js";
const target = process.argv[2];
const { DATABASE_URL, API_PORT, WEB_PORT, GOOGLE_CLIENT_ID, SOKO_BOARD_ACCESS } = config(target);
const children = [];
let closing = false;
function stop(code) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
function start(args, web = false) {
  const env = { ...process.env, API_PORT, WEB_PORT, GOOGLE_CLIENT_ID };
  if (web) {
    Reflect.deleteProperty(env, "RECEIPT_KEY");
    Reflect.deleteProperty(env, "DATABASE_URL");
    Reflect.deleteProperty(env, "MYSQL_PASSWORD");
    Reflect.deleteProperty(env, "MYSQL_ROOT_PASSWORD");
  } else Object.assign(env, { DATABASE_URL, SOKO_BOARD_ACCESS });
  const child = !web
    ? backend(args, env)
    : spawn(process.execPath, args, {
        stdio: "inherit",
        env,
        cwd: web ? "apps/web" : ".",
      });
  children.push(child);
  child.once("error", () => stop(1));
  child.once("exit", (code) => stop(code || 1));
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
start("api");
start("worker");
start(
  [
    "node_modules/next/dist/bin/next",
    target === "demo" ? "dev" : "start",
    ...(target === "demo" ? ["--webpack"] : []),
    "-H",
    "127.0.0.1",
    "-p",
    WEB_PORT,
  ],
  true,
);
