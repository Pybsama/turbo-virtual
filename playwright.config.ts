import { defineConfig, devices } from "@playwright/test";

const origin = "http://localhost:4600";

export default defineConfig({
  testDir: "test/browser",
  fullyParallel: true,
  // Every browser run, including a single file, tests current source.
  globalSetup: "./scripts/build.ts",
  // A failure leaves a trace to read; a passing test keeps nothing.
  use: { baseURL: origin, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: {
    command: "node test/fixtures/server.ts",
    url: `${origin}/other`,
    reuseExistingServer: false,
  },
});
