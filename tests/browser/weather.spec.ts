import { expect, test } from "./test";
import { fixture } from "../fixtures";
import {
  delayedSnowWeather,
  unavailableWeather,
  weatherFixture,
} from "../weather-fixture";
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
  const hours = region.getByRole("list", { name: "3時間ごとの予想降雪量" });
  const days = region
    .getByRole("list", { name: "日別の降雪と除雪候補" })
    .getByRole("listitem");
  const near = region.getByRole("radio", { name: "24時間" });
  const week = region.getByRole("radio", { name: "7日間" });
  const control = region.getByRole("radiogroup");
  const title = region.getByRole("heading", { name: "降雪・除雪の見通し" });
  const titleBlock = title.locator("..");
  await expect(near).toHaveAttribute("aria-checked", "true");
  await expect(near).toHaveCSS("min-height", "30px");
  const checkHeaderLayout = async () => {
    const bounds = (await control.boundingBox())!;
    const titleBounds = (await titleBlock.boundingBox())!;
    expect(bounds.width).toBeLessThanOrEqual(200);
    expect(bounds.x).toBeGreaterThanOrEqual(titleBounds.x + titleBounds.width);
    expect(bounds.y + bounds.height / 2).toBeCloseTo(
      titleBounds.y + titleBounds.height / 2,
      0,
    );
  };
  await checkHeaderLayout();
  await expect(
    region.getByText("12/21 09:00〜12/22 09:00", { exact: true }),
  ).toHaveCount(0);
  await expect(hours.getByRole("listitem")).toHaveCount(8);
  await expect(days).toHaveCount(0);
  await expect(hours.getByRole("listitem").first()).toHaveAttribute(
    "aria-label",
    "12/21 09:00〜12:00 3.6 cm",
  );
  await expect(region.getByText("12/21 09:00〜12:00")).toBeVisible();
  await expect(region.getByText("12/21 12:00〜15:00")).toBeVisible();
  await near.focus();
  await page.keyboard.press("ArrowRight");
  await expect(week).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(week).toHaveAttribute("aria-checked", "true");
  await expect(hours).toHaveCount(0);
  await expect(days).toHaveCount(7);
  await expect(days.nth(0)).toContainText("32.4 cm");
  await expect(days.nth(0)).toContainText("候補あり");
  await expect(days.nth(1)).toContainText("0 cm");
  await expect(days.nth(1)).toContainText("09〜15時");
  await expect(days.nth(2)).toContainText("― cm");
  await expect(days.nth(2)).toContainText("不明");
  await expect(days.nth(3)).toContainText("11〜14時");
  await expect(region.getByText(/9:00 取得/)).toHaveCount(0);
  await expect(
    region.getByRole("heading", { name: "週間気象予報" }),
  ).toHaveCount(0);
  await expect(
    region.getByRole("link", { name: "降雪・除雪の見通しの出典" }),
  ).toHaveCount(0);
  for (const text of [
    "候補の条件",
    "次の候補（気象条件）",
    "現在の時間帯を含む、新たに降る雪の量です。",
    "天候から選んだ目安です。作業の可否は現地で確認してください。",
    "予想降雪量（1日合計）",
    "候補は気象条件の目安です。安全性を保証するものではありません。",
  ]) {
    await expect(region.getByText(text, { exact: true })).toHaveCount(0);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await checkHeaderLayout();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await near.click();
  await expect(days).toHaveCount(0);
  expect(
    await hours.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBeTruthy();
  await week.click();
  await page.getByRole("tab", { name: "実測" }).click();
  await expect(days).toHaveCount(7);
  await expect(region.getByText("12/21 12:00〜15:00")).toBeVisible();
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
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
  await expect(region.getByText("更新待ち", { exact: true })).toBeVisible();
  await region.getByRole("radio", { name: "7日間" }).click();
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
  await region.getByRole("radio", { name: "7日間" }).click();
  await expect(region.getByText("時間帯未確定")).toBeVisible();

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
  await expect(region.getByText("降雪なし", { exact: true })).toBeVisible();
  await expect(region.getByText("候補なし", { exact: true })).toBeVisible();

  value = {
    ...windy,
    hours: [{ ...windy.hours[0], snowfall_cm: null }, ...windy.hours.slice(1)],
  };
  await page.reload();
  await expect(region.getByText("不明", { exact: true })).toHaveCount(2);
  await expect(region.getByText(/一部の時間帯が欠測しています/)).toBeVisible();
  await expect(
    region
      .getByRole("list", { name: "3時間ごとの予想降雪量" })
      .getByRole("listitem")
      .first(),
  ).toHaveAttribute("aria-label", "12/21 09:00〜12:00 ― cm");
});

test("does not show removal candidates before the first snowfall in the week", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(weatherFixture.fetched_at!));
  await page.route(weatherRoute, (route) =>
    route.fulfill({ json: delayedSnowWeather }),
  );
  await page.goto("/");
  const region = page.getByRole("region", { name: "降雪・除雪の見通し" });
  await expect(region.getByText("降雪なし", { exact: true })).toBeVisible();
  await expect(region.getByText("候補なし", { exact: true })).toBeVisible();
  await region.getByRole("radio", { name: "7日間" }).click();
  await expect(region.getByText("12/24 09:00〜11:00")).toBeVisible();
  await expect(region.getByText("12/24 11:00〜14:00")).toBeVisible();
  const days = region
    .getByRole("list", { name: "日別の降雪と除雪候補" })
    .getByRole("listitem");
  for (let index = 0; index < 3; index++) {
    await expect(days.nth(index)).toContainText("候補なし");
  }
  await expect(days.nth(3)).toContainText("11〜14時");
  await region.getByRole("radio", { name: "24時間" }).click();
  await expect(region.getByText("降雪なし", { exact: true })).toBeVisible();
});
