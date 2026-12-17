import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
export function config(target, env = parseEnv(readFileSync(".env", "utf8"))) {
  if (target !== "demo" && target !== "integration" && target !== "e2e")
    throw Error("Select demo, integration or e2e");
  function port(key) {
    const value = env[key];
    if (!value || !/^[1-9]\d{0,4}$/.test(value) || Number(value) > 65535)
      throw Error("Invalid " + key);
    return Number(value);
  }
  const database =
    target === "e2e" && process.env.SOKO_ACCEPTANCE_DB
      ? process.env.SOKO_ACCEPTANCE_DB
      : "soko_" + target;
  if (database !== "soko_" + target && !/^sokoaccept[a-f0-9]{24}$/.test(database))
    throw Error("Invalid disposable acceptance database");
  const mysql = port("MYSQL_PORT"),
    api = port("API_PORT"),
    web = port("WEB_PORT");
  if (new Set([mysql, api, web, 3200, 3201]).size !== 5)
    throw Error("Ports must be distinct and avoid test ports 3200 and 3201");
  const password = env.MYSQL_PASSWORD;
  if (!password || password.startsWith("replace_") || !/^[\w-]{16,128}$/.test(password))
    throw Error("Set MYSQL_PASSWORD to 16-128 letters, numbers, underscores or hyphens");
  const GOOGLE_CLIENT_ID = target === "demo" ? env.GOOGLE_CLIENT_ID?.trim() || "" : "";
  if (
    GOOGLE_CLIENT_ID &&
    !/^[0-9]+-[a-zA-Z0-9_-]+[.]apps[.]googleusercontent[.]com$/.test(GOOGLE_CLIENT_ID)
  )
    throw Error("Invalid Google web client ID");
  return {
    GOOGLE_CLIENT_ID,
    DATABASE_URL:
      "mysql://soko:" +
      password +
      "@127.0.0.1:" +
      mysql +
      "/" +
      database +
      "?connect_timeout=3&pool_timeout=3&socket_timeout=3",
    API_PORT: String(target === "e2e" ? 3201 : api),
    WEB_PORT: String(target === "e2e" ? 3200 : web),
  };
}
