import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["./tests/dialog-setup.ts"],
    coverage: {
      provider: "v8",
      include: [
        "lib/**/*.ts",
        "app/dashboard.tsx",
        "app/dashboard-readings.tsx",
        "app/camera-preview.tsx",
        "app/measurement-page.tsx",
        "app/dialog.tsx",
        "app/history/**/*.tsx",
        "app/site-header.tsx",
        "app/first-visit-tour.tsx",
        "app/data-sources.tsx",
        "app/settings/**/*.tsx",
        "app/weather-forecast.tsx",
        "app/snow-removal-recommendation.tsx",
        "app/roof-*.{ts,tsx}",
        "app/load-cell-settings.tsx",
        "app/use-load-cell-calibration-form.ts",
        "worker/**/*.js",
      ],
      exclude: ["lib/generated/**"],
      reportsDirectory: "coverage/unit",
      reporter: ["text", "json-summary", "html"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
