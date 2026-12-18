import { defineConfig, devices } from "@playwright/test";

/**
 * E2E smoke suite (quality stream). Runs against a production build on port 3203 with an invented,
 * freshly prepared database in .data/e2e (see e2e/prepare-db.ts). Sign-in gate off, AI and M365 stubbed.
 *   pnpm e2e            build + run both projects
 *   pnpm e2e:run        run without rebuilding (expects a fresh `pnpm build`)
 */
const PORT = Number(process.env.E2E_PORT ?? 3203);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: /.*\.spec\.ts$/,
  // Tests share one database and some change it (mark as sent, import, requests): run in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    trace: "off",
    screenshot: "only-on-failure",
    // The preinstalled Chromium (PLAYWRIGHT_BROWSERS_PATH) matches @playwright/test 1.63.
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }, // iPhone 16 (reference phone),
    },
  ],
  webServer: {
    command: `pnpm exec tsx e2e/prepare-db.ts && pnpm exec next start -p ${PORT}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI && process.env.E2E_REUSE === "1",
    timeout: 120_000,
    // deploy: E2E_DATABASE_URL runs the suite against real Postgres (the Vercel + Neon path) instead of PGlite.
    env: {
      ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL } : { PGLITE_DIR: ".data/e2e" }),
      GTMX_AUTH: "off",
      GTMX_AI_MODE: "stub",
      GTMX_M365_MODE: "stub",
      GTMX_ADDIN_MOCK: "1", // outlook stream: ?mock=<email> preview of the task pane
      GTMX_DEMO: "1", // onboarding stream: demo strip + "Try this"
    },
  },
});
