import worker from "../../worker/index.js";
import { atMinute, historyBucket } from "../history-window-fixture";
import { expect, test } from "./test";

test("a day with 1,440 readings is navigable to midnight on mobile", async ({
  page,
}) => {
  const bucket = historyBucket(
    Array.from({ length: 1440 }, (_, index) => atMinute(index)),
  );
  let failOnce = true;
  await page.route("**/api/v1/history?*", async (route) => {
    const url = new URL(route.request().url());
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
    };
    if (failOnce && url.searchParams.has("before")) {
      failOnce = false;
      return route.fulfill({ status: 503, headers });
    }
    const response = await worker.fetch(new Request(url), { READINGS: bucket });
    return route.fulfill({
      status: response.status,
      headers,
      body: await response.text(),
    });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/history/");
  const older = page.getByRole("button", { name: "さらに古い記録を表示" });
  for (const label of ["開始日", "終了日"]) {
    await expect(older).toBeVisible();
    await page.getByRole("button", { name: label + " 指定なし" }).click();
    await page.getByRole("button", { name: "2026年12月21日月曜日" }).click();
  }
  await expect(
    page.getByText(/グラフと集計の対象は.*07:20:00.*23:59:00/),
  ).toBeVisible();
  await older.click();
  await expect(page.getByText(/古い記録を取得できませんでした/)).toBeVisible();
  await older.click();
  await expect(
    page.getByText(/グラフと集計の対象は.*00:00:00.*07:19:00/),
  ).toBeVisible();
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows.nth(1)).toContainText("07:19:00");
  await page.getByRole("button", { name: "18ページ目" }).click();
  await expect(rows.last()).toContainText("00:00:00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.getByRole("button", { name: "期間内の最新の記録に戻る" }).click();
  await expect(rows.nth(1)).toContainText("23:59:00");
});
