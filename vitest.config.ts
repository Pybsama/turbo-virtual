import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // No unit tests exist until the first pure module lands.
    passWithNoTests: true,
  },
});
