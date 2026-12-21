import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// This suite needs its own static export with NEXT_PUBLIC_ENVIRONMENT=production.
export default defineConfig({
  testDir: "tests/history",
  outputDir: "test-results/history",
  forbidOnly: base.forbidOnly,
  use: base.use,
  webServer: {
    command: "npm run preview",
    url: base.use?.baseURL,
    reuseExistingServer: false,
  },
});
