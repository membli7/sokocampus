import { defineConfig } from "@playwright/test";
import shared from "./playwright.config.js";
if (!/^sokoaccept[a-f0-9]{24}$/.test(process.env.SOKO_ACCEPTANCE_DB ?? ""))
  throw Error("Run pnpm test:acceptance");
export default defineConfig({
  ...shared,
  testDir: "tests/acceptance",
  outputDir: ".local/acceptance-" + process.env.SOKO_ACCEPTANCE_DB,
  timeout: 150000,
  workers: 1,
  expect: { timeout: 12000 },
});
