import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  use: { baseURL: "http://127.0.0.1:3200" },
  webServer: {
    command: "node scripts/start.ts e2e",
    url: "http://127.0.0.1:3200/api/v1/health/ready",
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [
    { name: "phone", use: { viewport: { width: 360, height: 800 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 1024 } } },
  ],
});
