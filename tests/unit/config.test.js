import { config } from "../../scripts/config.js";
const valid = {
  MYSQL_PORT: "33306",
  API_PORT: "3101",
  WEB_PORT: "3100",
  MYSQL_PASSWORD: "a".repeat(24),
};
test.each(["demo", "integration", "e2e"])("isolates %s", (target) => {
  expect(new URL(config(target, valid).DATABASE_URL).pathname).toBe("/soko_" + target);
});
test("rejects arbitrary database selection", () =>
  expect(() => config("production", valid)).toThrow());
test.each([
  { MYSQL_PASSWORD: "" },
  { MYSQL_PASSWORD: "replace_with_random_app_secret" },
  { WEB_PORT: "3101" },
  { API_PORT: "3200" },
  { MYSQL_PORT: "65536" },
  { WEB_PORT: "1.5" },
])("rejects invalid settings", (overrides) => {
  expect(() => config("demo", { ...valid, ...overrides })).toThrow();
});
test("board access is explicit and rejects misspelled restrictions", () => {
  expect(config("demo", valid).SOKO_BOARD_ACCESS).toBe("open");
  expect(config("demo", { ...valid, SOKO_BOARD_ACCESS: "verified" }).SOKO_BOARD_ACCESS).toBe(
    "verified",
  );
  expect(() => config("demo", { ...valid, SOKO_BOARD_ACCESS: "verify" })).toThrow();
});
