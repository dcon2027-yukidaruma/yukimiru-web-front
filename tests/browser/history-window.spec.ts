import worker from "../history/worker-entry.js";
import { atMinute, historyBucket } from "../history-window-fixture";
import { expect, test } from "./test";

test("history refresh downloads only a newly arrived reading", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "EventSource", { value: undefined });
    Object.defineProperty(window, "RTCPeerConnection", { value: undefined });
  });
  await page.clock.install({ time: new Date(atMinute(10)) });
  let bucket = historyBucket([atMinute(1), atMinute(3)]);
  const reads: string[] = [];
  const requests: URL[] = [];
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/history?*", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const response = await worker.fetch(new Request(url), {
      READINGS: {
        list: bucket.list,
        get(key: string) {
          reads.push(key);
          return bucket.get(key);
        },
      },
    });
    await route.fulfill({
      status: response.status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: await response.text(),
    });
  });
  await page.goto("/history/");
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows).toHaveCount(5);
  expect(reads).toHaveLength(4);

  const unchanged = page.waitForResponse(
    (response) => new URL(response.url()).searchParams.get("sync") === "1",
  );
  await page.clock.fastForward(30_000);
  expect(await (await unchanged).json()).toMatchObject({
    sync: true,
    unchanged: true,
  });
  expect(reads).toHaveLength(4);

  bucket = historyBucket([atMinute(1), atMinute(2), atMinute(3)]);
  await page.clock.fastForward(30_000);
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(3)).toContainText("00:02:00");
  expect(reads).toHaveLength(5);
  expect(
    requests.filter((request) => request.searchParams.has("keys")),
  ).toHaveLength(1);
});

test("a day with 1,440 readings is navigable to midnight on mobile", async ({
  page,
}) => {
  const bucket = historyBucket(
    Array.from({ length: 1440 }, (_, index) => atMinute(index)),
  );
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/history?*", async (route) => {
    const url = new URL(route.request().url());
    const response = await worker.fetch(new Request(url), { READINGS: bucket });
    return route.fulfill({
      status: response.status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: await response.text(),
    });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/history/");
  for (const label of ["開始日", "終了日"]) {
    await page.getByRole("button", { name: label + " 指定なし" }).click();
    await page.getByRole("button", { name: "2026年12月21日月曜日" }).click();
  }
  await expect(page.getByText("1–25 / 1440件")).toBeVisible();
  await expect(page.getByLabel("計測の集計")).toContainText("1440");
  await expect(page.getByText(/グラフと集計の対象は/)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "さらに古い記録を表示" }),
  ).toHaveCount(0);
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows.nth(1)).toContainText("23:59:00");
  await page.getByRole("button", { name: "58ページ目" }).click();
  await expect(rows.last()).toContainText("00:00:00");
  await expect(page.getByText("1426–1440 / 1440件")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
