import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    coverage: {
      provider: "v8",
      include: [
        "lib/**/*.ts",
        "app/dashboard.tsx",
        "app/site-header.tsx",
        "app/data-sources.tsx",
        "app/settings/**/*.tsx",
        "app/weather-forecast.tsx",
        "app/roof-*.{ts,tsx}",
        "worker/**/*.js",
      ],
      reportsDirectory: "coverage/unit",
      reporter: ["text", "json-summary", "html"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
