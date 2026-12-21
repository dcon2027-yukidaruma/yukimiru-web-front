import { defineConfig, devices } from "@playwright/test";
const origin = "http://127.0.0.1:3000";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 25_000,
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  projects: [{ name: "integration" }, { name: "e2e" }],
  reporter: [["list"], ["./tests/browser/coverage-reporter.ts"]],
  webServer: {
    command: "npm run preview",
    url: origin,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    channel: "chromium",
    launchOptions: {
      args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    },
    baseURL: origin,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
