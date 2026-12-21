import { defineConfig, devices } from "@playwright/test";

const walk = process.env.ADMIN_WALK === "1";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30 * 1000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "line",
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:5173",
    trace: "on-first-retry",
    channel: walk && process.platform === "win32" ? "msedge" : undefined,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.E2E_SKIP_WEBSERVER === "1" ? undefined : {
    command: walk
      ? process.env.WALK_BUILD
        ? `node node_modules/vite/bin/vite.js preview --outDir ${JSON.stringify(process.env.WALK_BUILD)} --host 127.0.0.1 --strictPort --port ${new URL(process.env.E2E_BASE_URL!).port}`
        : `npm run dev -- --host 127.0.0.1 --strictPort --port ${new URL(process.env.E2E_BASE_URL!).port}`
      : "npm run dev",
    url: process.env.E2E_BASE_URL || "http://localhost:5173",
    reuseExistingServer: !walk && !process.env.CI,
    timeout: 120 * 1000,
  },
});
