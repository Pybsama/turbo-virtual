import { defineConfig, devices } from "@playwright/test";

const origin = "http://127.0.0.1:4610";

export default defineConfig({
  testDir: "playground/test",
  // Every page shares the one mailbox of the server, so tests take turns.
  fullyParallel: false,
  workers: 1,
  use: { baseURL: origin, trace: "retain-on-failure" },
  // The element's behavior is tested in three browsers already; this run only
  // guards the playground.
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: "npm --prefix playground run dev",
    url: `${origin}/`,
    reuseExistingServer: false,
  },
});
