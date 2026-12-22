import { test as base } from "@playwright/test";
export { expect } from "@playwright/test";
export const test = base.extend<{
  browserCoverage: void;
  firstVisitTour: boolean;
}>({
  firstVisitTour: [false, { option: true }],
  browserCoverage: [
    async ({ page, firstVisitTour }, use, testInfo) => {
      if (!firstVisitTour) {
        await page.addInitScript(() =>
          localStorage.setItem("yukimiru-first-visit-tour-v1", "1"),
        );
      }
      if (testInfo.project.name === "integration") {
        await page.route("**/api/v1/history/view?*", (route) =>
          route.fulfill({
            status: 404,
            headers: { "Access-Control-Allow-Origin": "*" },
          }),
        );
      }
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      await use();
      const entries = (await page.coverage.stopJSCoverage()).filter(({ url }) =>
        new URL(url).pathname.startsWith("/_next/static/"),
      );
      await testInfo.attach("browser-coverage", {
        body: JSON.stringify(entries),
        contentType: "application/json",
      });
    },
    { auto: true },
  ],
});
