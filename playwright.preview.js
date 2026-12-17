import { defineConfig } from "@playwright/test";
import { config } from "./scripts/config.js";
const baseURL = "http://127.0.0.1:" + config("demo").WEB_PORT;
export default defineConfig({
    testDir: "tests/browser",
    testMatch: "preview.spec.js",
    timeout: 100000,
    expect: { timeout: 15000 },
    use: { channel: process.env.PLAYWRIGHT_CHANNEL, baseURL },
    webServer: { command: "pnpm dev", url: baseURL + "/api/v1/health/ready", timeout: 180000 },
});
