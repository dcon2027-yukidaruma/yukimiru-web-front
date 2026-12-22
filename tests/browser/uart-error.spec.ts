import { expect, test } from "./test";
import { fixture } from "../fixtures";
import type { Dashboard } from "../../lib/dashboard";

test("water distance sensor error is explained on the dashboard and in history", async ({
  page,
}) => {
  const rawError = "no complete SEN0598 frame received in 3 seconds";
  const message = "センサーから正常な応答がありません。";
  const latest = {
    ...fixture.latest!,
    readings: {
      ...fixture.latest!.readings,
      uart: { status: "read_error", error: rawError },
    },
  };
  const data: Dashboard = {
    ...fixture,
    latest,
    history: [latest],
    sensor_states: { ...fixture.sensor_states, uart: "read_error" },
  };
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({ json: data }),
  );
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { latest, samples: [latest], next: null },
    }),
  );
  await page.goto("/");
  const sensor = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "水中超音波距離", exact: true }),
  });
  await expect(sensor.getByText("取得エラー")).toBeVisible();
  await expect(sensor.getByText(message)).toBeVisible();
  await expect(page.getByText(rawError)).toHaveCount(0);

  await page.getByRole("link", { name: "履歴", exact: true }).click();
  await page.getByLabel("グラフの項目").selectOption("uart:distance_mm");
  const table = page.getByRole("table");
  await expect(table.getByText("取得エラー")).toBeVisible();
  await expect(table.getByText(message)).toBeVisible();
  await expect(page.getByText(rawError)).toHaveCount(0);
});
