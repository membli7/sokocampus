import { defineConfig } from "@playwright/test";
import shared from "./playwright.config.js";
if (!/^sokoaccept[a-f0-9]{24}$/.test(process.env.SOKO_ACCEPTANCE_DB ?? ""))
  throw Error("Run pnpm test:acceptance");
export default defineConfig({
  ...shared,
  testDir: "tests/acceptance",
  outputDir: ".local/acceptance-" + process.env.SOKO_ACCEPTANCE_DB,
  projects: [
    ...shared.projects.map((project) => ({ ...project, testMatch: "**/financial.spec.js" })),
    ...["review", "zoom"].map((name) => ({
      name,
      testMatch: "**/review.spec.js",
      timeout: 300000,
    })),
  ],
  timeout: 150000,
  workers: 1,
  expect: { timeout: 12000 },
});
