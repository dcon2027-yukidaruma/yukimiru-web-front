import { expect, test } from "./test";
import { emptyDashboard } from "../fixtures";
import { unavailableWeather } from "../weather-fixture";

test.use({ replayMode: false });

test("keeps the provisional camera reading separate from existing sources", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "integration",
    "Uses a synthetic camera estimate",
  );
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({ json: emptyDashboard("measured") }),
  );
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ json: unavailableWeather }),
  );
  let cameraRequests = 0;
  await page.route("**/api/v1/camera-snow-estimate", (route) => {
    cameraRequests++;
    const now = Date.now();
    return route.fulfill({
      json: {
        device_id: "roof-01",
        source: "camera_estimate",
        target: "far_edge_center",
        status: "provisional",
        depth_cm: 27.5,
        observed_at: new Date(now - 5_000).toISOString(),
        valid_until: new Date(now + 175_000).toISOString(),
      },
    });
  });

  await page.goto("/");
  const reading = page.getByRole("region", {
    name: "カメラ推定・暫定（奥の縁の中央）",
  });
  await expect(reading).toHaveCount(0);
  expect(cameraRequests).toBe(0);

  const measured = page.getByRole("tab", { name: "実測", exact: true });
  await measured.focus();
  await measured.press("Enter");
  await expect(reading.getByRole("status")).toContainText("27.5 cm");
  await expect(
    reading.getByText("屋根中央付近の実測を基準に換算"),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "屋根雪の3Dモデル" }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reading.getByRole("status")).toContainText("撮影時刻");
  const bounds = await reading.boundingBox();
  expect(bounds && bounds.x + bounds.width).toBeLessThanOrEqual(390);

  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await expect(reading).toHaveCount(0);
});
