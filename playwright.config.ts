import { defineConfig, devices, type Project } from "@playwright/test";

const origin = "http://localhost:4600";

const browsers = [
  { name: "chromium", use: devices["Desktop Chrome"] },
  { name: "firefox", use: devices["Desktop Firefox"] },
  { name: "webkit", use: devices["Desktop Safari"] },
];

export default defineConfig({
  testDir: "test/browser",
  fullyParallel: true,
  // Every browser run, including a single file, tests current source.
  globalSetup: "./scripts/build.ts",
  // A failure leaves a trace to read; a passing test keeps nothing.
  use: { baseURL: origin, trace: "retain-on-failure" },
  projects: [
    ...browsers,
    // As on a scaled screen, where rows can start and end at fractions of a CSS pixel. Only for
    // tests of where rows are, which have the tag in their title.
    ...browsers.map(
      ({ name, use }) =>
        ({
          name: `${name}-1.5`,
          grep: /@pixel-ratio/,
          use: { ...use, deviceScaleFactor: 1.5 },
        }) satisfies Project,
    ),
  ],
  webServer: {
    command: "node test/fixtures/server.ts",
    url: `${origin}/other`,
    reuseExistingServer: false,
  },
});
