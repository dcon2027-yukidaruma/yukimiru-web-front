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
  await page.goto("/");
  const region = page.getByRole("region", { name: "気象情報" });
  await expect(region).toBeVisible();
  await expect(region.getByText("新潟県長岡市周辺")).toBeVisible();
  const days = region
    .getByRole("list", { name: /日別の気象予報/ })
    .getByRole("listitem");
  const hours = region.getByRole("list", { name: /時間別の気象予報/ });
  await expect(hours.getByRole("listitem")).toHaveCount(24);
  await expect(hours.getByRole("listitem").first()).toContainText(
    "09:00〜10:00",
  );
  await expect(hours.getByRole("listitem").first()).toContainText("1.2 cm");
  await expect(
    region.getByRole("heading", { name: "現在の気象状況" }),
  ).toBeVisible();
  await expect(days).toHaveCount(7);
  await expect(days.nth(0)).toContainText("強い雪");
  await expect(days.nth(0)).toContainText("32.4 cm");
  await expect(days.nth(0)).toContainText("-8℃");
  await expect(days.nth(1)).toContainText("0 cm");
  await expect(days.nth(2)).toContainText("天気不明");
  await expect(days.nth(2)).toContainText("― cm");
  await expect(region.getByText(/9:00 取得/)).toBeVisible();
  await expect(region.getByText(/JST|Open-Meteo/)).toHaveCount(0);
  await expect(
    region.getByRole("link", { name: "気象予報の出典" }),
  ).toHaveAttribute("href", "/settings/#data-sources");
  await page.setViewportSize({ width: 375, height: 812 });
  const shelf = region.getByRole("list", { name: /日別の気象予報/ });
  expect(
    await hours.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBeTruthy();
  await hours.focus();
  await expect(hours).toBeFocused();
  await hours.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect(hours.getByRole("listitem").last()).toBeInViewport();
  expect(
    await shelf.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await shelf.focus();
  await expect(shelf).toBeFocused();
  await shelf.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect(days.last()).toBeInViewport();
  await page.getByRole("tab", { name: "実測" }).click();
  await expect(
    region.getByRole("list", { name: /日別の気象予報/ }).getByRole("listitem"),
  ).toHaveCount(7);
  await expect(region.getByText("新潟県長岡市周辺")).toBeVisible();
  await region.getByRole("link", { name: "気象予報の出典" }).click();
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
  await page.clock.install();
  let value: unknown = { ...weatherFixture, status: "stale" };
  let fail = false;
  let requests = 0;
  await page.route(weatherRoute, (route) => {
    requests++;
    return fail ? route.abort() : route.fulfill({ json: value });
  });
  await page.goto("/");
  const region = page.getByRole("region", { name: "気象情報" });
  await expect(region.getByText("前回取得した予報")).toBeVisible();
  await expect(
    region.getByRole("heading", { name: "前回の気象状況" }),
  ).toBeVisible();
  await expect(
    region.getByRole("list", { name: /日別の気象予報/ }).getByRole("listitem"),
  ).toHaveCount(7);
  value = unavailableWeather;
  await page.clock.fastForward(61_000);
  await expect(
    region.getByText(/気象予報を取得できませんでした/),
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
    region.getByRole("list", { name: /日別の気象予報/ }).getByRole("listitem"),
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
      .getByRole("list", { name: /日別の気象予報/ })
      .getByRole("listitem")
      .first(),
  ).toContainText("60 cm");
});
