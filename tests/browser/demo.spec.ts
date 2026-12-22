import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";
import { weatherFixture } from "../weather-fixture";

test.use({ replayMode: false });

test("shows a complete sample demonstration with calibrated roof and sensor history", async ({
  page,
}, testInfo) => {
  let measurementRequests = 0;
  await page.route("**/api/v1/dashboard?*", (route) => {
    measurementRequests++;
    const measured =
      new URL(route.request().url()).searchParams.get("source") === "measured";
    return route.fulfill({
      json: measured ? emptyDashboard("measured") : fixture,
    });
  });
  await page.route("**/api/v1/history?*", (route) => {
    measurementRequests++;
    return route.fulfill({ status: 404 });
  });
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ json: weatherFixture }),
  );
  await page.clock.setFixedTime(new Date(weatherFixture.fetched_at!));
  await page.goto("/");
  const roof = page.getByLabel("屋根雪の3Dモデル");
  await expect(roof.getByText("48 cm")).toBeVisible();
  await expect(roof.getByText("除雪推奨", { exact: true })).toBeVisible();
  await expect(
    page.locator(".sensor-grid").getByText("正常", { exact: true }),
  ).toHaveCount(7);
  await expect(page.getByText("未校正", { exact: true })).toHaveCount(0);
  await expect(page.locator(".roof-viewport")).toHaveAttribute(
    "data-render-state",
    "ready",
  );
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "48",
  );
  await expect(
    page
      .getByRole("list", { name: "3時間ごとの予想降雪量" })
      .getByRole("listitem"),
  ).toHaveCount(8);
  await page.screenshot({
    path: testInfo.outputPath("demo-desktop.png"),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(roof.getByText("48 cm")).toBeVisible();
  // Resizing clears the WebGL buffer before the ResizeObserver schedules a draw.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
      ),
  );
  await page.screenshot({
    path: testInfo.outputPath("demo-mobile-dark.png"),
  });
  await page.getByRole("link", { name: "履歴", exact: true }).click();
  await page.getByLabel("グラフの項目").selectOption("hx711_10kg:counts");
  await expect(
    page.getByRole("table").getByText("正常", { exact: true }),
  ).toHaveCount(25);
  expect(measurementRequests).toBe(0);
  await page.getByLabel("表示データ").focus();
  await page.getByLabel("表示データ").selectOption("replay");
  await expect(page.getByLabel("表示データ")).toBeFocused();
  await page.getByLabel("グラフの項目").selectOption("hx711_10kg:counts");
  await expect(
    page.getByRole("table").getByText("未校正", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(roof.getByText("判定不可")).toBeVisible();
  await page.getByRole("tab", { name: "実測" }).click();
  await expect(page.getByText(/まだ計測データがありません/)).toBeVisible();
  await expect(page.getByLabel("表示データ")).toHaveCount(0);
});
