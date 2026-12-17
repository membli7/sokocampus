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

test("only browser tests can select a generated acceptance database", () => {
  const previous = process.env.SOKO_ACCEPTANCE_DB;
  try {
    const name = "sokoaccept" + "a".repeat(24);
    process.env.SOKO_ACCEPTANCE_DB = name;
    expect(new URL(config("e2e", valid).DATABASE_URL).pathname).toBe("/" + name);
    for (const target of ["demo", "integration"])
      expect(new URL(config(target, valid).DATABASE_URL).pathname).toBe("/soko_" + target);
    for (const input of ["soko_demo", "soko_integration", "sokoaccept", name + "x", name + "\n"]) {
      process.env.SOKO_ACCEPTANCE_DB = input;
      expect(() => config("e2e", valid)).toThrow();
    }
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, "SOKO_ACCEPTANCE_DB");
    else process.env.SOKO_ACCEPTANCE_DB = previous;
  }
});
