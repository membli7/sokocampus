import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  globalSetup: "./tests/support/prepare-campus.js",
  use: { channel: process.env.PLAYWRIGHT_CHANNEL, baseURL: "http://127.0.0.1:3200" },
  webServer: {
    command: "node scripts/start.js e2e",
    url: "http://127.0.0.1:3200/api/v1/health/ready",
    reuseExistingServer: false,
    timeout: 120000,
  },
  projects: [
    { name: "phone", use: { viewport: { width: 360, height: 800 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 1024 } } },
  ],
});
