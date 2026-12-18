import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3200);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Uses the locally installed Chrome when Playwright's own browser isn't downloaded.
    channel: process.env.PW_CHANNEL ?? "chrome",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel: process.env.PW_CHANNEL ?? "chrome" } },
  ],
  webServer: {
    command: `pnpm start --port ${PORT}`,
    url: `http://localhost:${PORT}/create`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { AI_PROVIDER: "mock", DATABASE_URL: "file:./data/e2e.db", ADMIN_PASSWORD: "", RATE_LIMIT_SCALE: "10" },
  },
});
