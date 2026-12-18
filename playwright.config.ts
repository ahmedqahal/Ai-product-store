import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3200);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  reporter: [["list"]],
  // Signs up one merchant and reuses the session in every test (tests/e2e/.auth).
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Uses the locally installed Chrome when Playwright's own browser isn't downloaded.
    channel: process.env.PW_CHANNEL ?? "chrome",
    screenshot: "only-on-failure",
    storageState: "tests/e2e/.auth/merchant.json",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel: process.env.PW_CHANNEL ?? "chrome" } },
  ],
  webServer: {
    command: `pnpm start --port ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      AI_PROVIDER: "mock",
      DATABASE_URL: "file:./data/e2e.db",
      RATE_LIMIT_SCALE: "10",
      AUTH_DEMO_CODES: "1",
      BETTER_AUTH_SECRET: "e2e-only-secret-not-for-production-000000",
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
    },
  },
});
