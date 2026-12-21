import { expect, test } from "./test";
import { fixture } from "../fixtures";
import { unavailableWeather, weatherFixture } from "../weather-fixture";
import { parseWeather } from "../../lib/weather";

const weatherRoute = "**/api/v1/weather";
const api = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === "integration") {
    await page.route("**/api/v1/dashboard?*", (route) =>
      route.fulfill({ json: fixture }),
    );
  }
});

test("shows a real forecast separately from the selected sensor source on mobile and desktop", async ({
  page,
  request,
}, testInfo) => {
  if (testInfo.project.name === "e2e") {
    const response = await request.get(`${api}/api/v1/weather`);
    expect(response.ok()).toBeTruthy();
    // The live upstream provider may be unavailable in CI. All states must
    // conform to the public contract, including explicit missing values.
    const payload = await response.json();
    expect(() => parseWeather(payload)).not.toThrow();
  }

  await page.route(weatherRoute, (route) => {
    expect(new URL(route.request().url()).search).toBe("");
    return route.fulfill({ json: weatherFixture });
  });
  await page.clock.setFixedTime(new Date(weatherFixture.fetched_at!));
  await page.goto("/");
  const region = page.getByRole("region", { name: "降雪・除雪の見通し" });
  await expect(region).toBeVisible();
  await expect(region.getByText("新潟県長岡市周辺")).toBeVisible();
  const days = region
    .getByRole("list", { name: "日別の降雪と除雪候補" })
    .getByRole("listitem");
  const hours = region.getByRole("list", { name: "3時間ごとの予想降雪量" });
  await expect(hours.getByRole("listitem")).toHaveCount(8);
  await expect(hours.getByRole("listitem").first()).toHaveAttribute(
    "aria-label",
    "12/21 09:00〜12:00 3.6 cm",
  );
  await expect(region.getByText("12/21 09:00〜12:00")).toBeVisible();
  await expect(region.getByText("12/21 12:00〜15:00")).toBeVisible();
  await expect(region.getByText(/瞬間風速 最大 3.6/)).toBeVisible();
  await expect(
    region.getByRole("heading", { name: "週間気象予報" }),
  ).toHaveCount(0);
  await expect(days).toHaveCount(7);
  await expect(days.nth(0)).toContainText("32.4 cm");
  await expect(days.nth(0)).toContainText("候補あり");
  await expect(days.nth(1)).toContainText("0 cm");
  await expect(days.nth(1)).toContainText("09〜15時");
  await expect(days.nth(2)).toContainText("― cm");
  await expect(days.nth(2)).toContainText("不明");
  await expect(days.nth(3)).toContainText("11〜14時");
  await expect(region.getByText(/9:00 取得/)).toBeVisible();
  await expect(region.getByText(/JST|Open-Meteo/)).toHaveCount(0);
  await expect(
    region.getByRole("link", { name: "降雪・除雪の見通しの出典" }),
  ).toHaveAttribute("href", "/settings/#data-sources");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await hours.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.getByText("候補の条件", { exact: true }).click();
  await expect(region.getByText(/降水確率20%以下/)).toBeVisible();
  await page.getByRole("tab", { name: "実測" }).click();
  await expect(days).toHaveCount(7);
  await expect(region.getByText("12/21 12:00〜15:00")).toBeVisible();
  await region.getByRole("link", { name: "降雪・除雪の見通しの出典" }).click();
  await expect(page).toHaveURL(/\/settings\/#data-sources$/);
  const dataSources = page.getByRole("region", { name: "データの出典" });
  await expect(
    dataSources.getByRole("link", { name: "Open-Meteo" }),
  ).toHaveAttribute("href", weatherFixture.source_url);
  await expect(
    dataSources.getByRole("link", { name: "CC BY 4.0" }),
  ).toBeVisible();
});

test("marks stale and unavailable forecasts, retries automatically, and updates a fresh forecast", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(weatherFixture.fetched_at!) });
  let value: unknown = { ...weatherFixture, status: "stale" };
  let fail = false;
  let requests = 0;
  await page.route(weatherRoute, (route) => {
    requests++;
    return fail ? route.abort() : route.fulfill({ json: value });
  });
  await page.goto("/");
  const region = page.getByRole("region", { name: "降雪・除雪の見通し" });
  await expect(region.getByText("前回取得した予報")).toBeVisible();
  await expect(
    region.getByText("最新の予報が取得できるまで候補を表示できません。"),
  ).toBeVisible();
  await expect(
    region
      .getByRole("list", { name: "日別の降雪と除雪候補" })
      .getByRole("listitem"),
  ).toHaveCount(7);
  value = unavailableWeather;
  await page.clock.fastForward(61_000);
  await expect(
    region.getByText(/降雪予測・除雪候補を取得できませんでした/),
  ).toBeVisible();
  await expect(region.getByRole("listitem")).toHaveCount(0);
  fail = true;
  const failedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().endsWith("/api/v1/weather"),
  });
  await page.clock.fastForward(61_000);
  await failedRequest;
  fail = false;
  value = weatherFixture;
  await page.clock.fastForward(61_000);
  await expect(
    region
      .getByRole("list", { name: "日別の降雪と除雪候補" })
      .getByRole("listitem"),
  ).toHaveCount(7);
  await expect(region.getByText("前回取得した予報")).toHaveCount(0);
  const before = requests;
  value = {
    ...weatherFixture,
    days: [
      { ...weatherFixture.days[0], snowfall_cm: 60 },
      ...weatherFixture.days.slice(1),
    ],
  };
  await page.clock.fastForward(1_700_000);
  expect(requests).toBe(before);
  await page.clock.fastForward(101_000);
  await expect(
    region
      .getByRole("list", { name: "日別の降雪と除雪候補" })
      .getByRole("listitem")
      .first(),
  ).toContainText("60 cm");
});

test("distinguishes a day-only candidate, no snowfall and wind-limited or unknown conditions", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(weatherFixture.fetched_at!));
  let value: unknown = { ...weatherFixture, hours: [], later_hours: [] };
  await page.route(weatherRoute, (route) => route.fulfill({ json: value }));
  await page.goto("/");
  const region = page.getByRole("region", { name: "降雪・除雪の見通し" });
  await expect(
    region.getByText("時間別の降雪予測を取得できませんでした。"),
  ).toBeVisible();
  await expect(region.getByText("日別の候補")).toBeVisible();
  await expect(region.getByText("時間帯はまだ判定できません。")).toBeVisible();

  const windy = {
    ...weatherFixture,
    hours: weatherFixture.hours!.map((hour) => ({
      ...hour,
      snowfall_cm: 0,
      weather_code: 3,
      wind_gust_m_s: 15,
    })),
    later_hours: [],
    days: weatherFixture.days.map((day) => ({
      ...day,
      snowfall_cm: 0,
      weather_code: 3,
      wind_gust_max_m_s: 15,
    })),
  };
  value = windy;
  await page.reload();
  await expect(region.getByText("予報範囲に降雪なし")).toBeVisible();
  await expect(
    region.getByText("今の予報から条件に合う候補は見つかりません。"),
  ).toBeVisible();

  value = {
    ...windy,
    hours: [{ ...windy.hours[0], snowfall_cm: null }, ...windy.hours.slice(1)],
  };
  await page.reload();
  await expect(region.getByText("一部欠測・不明")).toBeVisible();
  await expect(region.getByText(/一部の時間帯が欠測しています/)).toBeVisible();
  await expect(
    region
      .getByRole("list", { name: "3時間ごとの予想降雪量" })
      .getByRole("listitem")
      .first(),
  ).toHaveAttribute("aria-label", "12/21 09:00〜12:00 ― cm");
});
