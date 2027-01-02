import { expect, test } from "./test";
import { emptyDashboard } from "../fixtures";
import {
  candidateRecommendation,
  measuredUnavailableRecommendation,
  weatherReferenceRecommendation,
} from "../snow-removal-fixture";
import { unavailableWeather } from "../weather-fixture";

test.use({ replayMode: false });

test("presents the DL candidate, recalculates for a new threshold and withholds measured recommendations", async ({
  page,
}, testInfo) => {
  const mocked = testInfo.project.name === "integration";
  if (mocked) {
    await page.route("**/api/v1/snow-removal/recommendation?*", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("source") === "measured") {
        return route.fulfill({ json: measuredUnavailableRecommendation });
      }
      const threshold = query.get("threshold_kg");
      const response = {
        "1.35": candidateRecommendation,
        "4": weatherReferenceRecommendation,
        "0.85": {
          ...candidateRecommendation,
          status: "no_slot",
          candidate: null,
        },
        "0.1": {
          ...candidateRecommendation,
          status: "already_reached",
          candidate: null,
          slots: [],
        },
      };
      const json = response[threshold as keyof typeof response];
      if (!json) return route.fulfill({ status: 400 });
      return route.fulfill({ json });
    });
    await page.route("**/api/v1/dashboard?*", (route) =>
      route.fulfill({ json: emptyDashboard("measured") }),
    );
    await page.route("**/api/v1/weather", (route) =>
      route.fulfill({ json: unavailableWeather }),
    );
  }
  await page.goto("/");
  const panel = page.getByRole("region", { name: "除雪日時の提案（DL試作）" });
  const result = panel.getByRole("status");
  const threshold = panel.getByRole("spinbutton", {
    name: "受け板の積雪質量の目安（kg）",
  });

  await expect(panel.getByText("実雪での精度は未検証")).toBeVisible();
  await expect(panel.getByText(/推薦用の合成データ/)).toBeVisible();
  await expect(result.getByText("除雪の候補日時")).toBeVisible();
  await expect(
    result.getByText(/\d+\/\d+ 0?8:00〜12:00|\d+\/\d+ 12:00〜16:00/),
  ).toBeVisible();
  await expect(
    panel
      .getByRole("list", { name: "時間帯ごとの推奨度" })
      .getByRole("listitem")
      .first(),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "降雪・除雪の見通し" })
      .getByText(/気象予報をもとにした目安/),
  ).toBeVisible();
  await panel.screenshot({
    path: testInfo.outputPath("snow-removal-candidate.png"),
  });

  await threshold.fill("4");
  await panel.getByRole("button", { name: "目安を適用" }).click();
  await expect(result.getByText(/72時間以内に目安へ達しない/)).toBeVisible();
  await expect(result.getByText(/天候の参考枠/)).toBeVisible();
  await expect(result.getByText("除雪の候補日時")).toHaveCount(0);
  await expect(result.getByText("適用した目安 4.00 kg")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.emulateMedia({ colorScheme: "dark" });
  await panel.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await panel.screenshot({
    path: testInfo.outputPath("snow-removal-reference-mobile.png"),
  });

  for (const [value, message] of [
    ["0.85", /完了できる候補枠がありません/],
    ["0.10", /すでに目安に達しています/],
  ] as const) {
    await threshold.fill(value);
    await panel.getByRole("button", { name: "目安を適用" }).click();
    await expect(result.getByText(message)).toBeVisible();
    await expect(result.getByText(/除雪の候補日時|天候の参考枠/)).toHaveCount(
      0,
    );
  }

  await page.getByRole("tab", { name: "実測" }).click();
  await expect(panel.getByText(/実測データ/)).toBeVisible();
  await expect(
    result.getByText(
      mocked ? /ロードセルが未校正/ : /欠測|未校正|検証が完了するまで/,
    ),
  ).toBeVisible();
  await expect(threshold).toHaveCount(0);
  await expect(result.getByText("除雪の候補日時")).toHaveCount(0);
  if (mocked) {
    await expect(panel.getByText("未取得")).toBeVisible();
    await expect(panel.getByText("屋外用プローブ温度")).toBeVisible();
    await expect(panel.getByText("-3.2 ℃")).toBeVisible();
    await expect(panel.getByText("-4.5 ℃")).toHaveCount(0);
    await expect(panel.getByText("69.8 %RH")).toHaveCount(0);
    await panel.evaluate((element) =>
      element.scrollIntoView({ block: "start" }),
    );
    await panel.screenshot({
      path: testInfo.outputPath("snow-removal-unavailable-mobile.png"),
    });
  }

  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await page.getByLabel("表示データ").selectOption("replay");
  await expect(
    panel.getByText("再生データでは除雪日時の提案を利用できません。"),
  ).toBeVisible();
  await expect(result.getByText("除雪の候補日時")).toHaveCount(0);
});

test("fails closed and retries when the prediction service is unavailable", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === "e2e",
    "The integration test controls service failures.",
  );
  let failed = false;
  await page.route("**/api/v1/snow-removal/recommendation?*", (route) => {
    if (failed) return route.fulfill({ json: candidateRecommendation });
    failed = true;
    return route.fulfill({ status: 503 });
  });
  await page.goto("/");
  const panel = page.getByRole("region", { name: "除雪日時の提案（DL試作）" });
  await expect(
    panel.getByText("除雪日時の提案を取得できませんでした。"),
  ).toBeVisible();
  await expect(panel.getByText("除雪の候補日時")).toHaveCount(0);
  await panel.getByRole("button", { name: "再試行" }).click();
  await expect(panel.getByText("除雪の候補日時")).toBeVisible();
});
