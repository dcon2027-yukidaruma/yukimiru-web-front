import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";
import { measuredLoadDashboard } from "../load-cell-fixture";

const first = "2026-12-22T00:00:00Z";
const second = "2026-12-22T00:01:00Z";
const third = "2026-12-22T00:02:00Z";

test("calibrates both measured cells from new readings and shows kg through navigation and reload", async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date(third));
  await page.addInitScript(() => {
    const events = new Set<TestEventSource>();
    class TestEventSource {
      onmessage?: (event: MessageEvent) => void;
      constructor() {
        events.add(this);
      }
      close() {
        events.delete(this);
      }
    }
    Object.defineProperty(window, "EventSource", { value: TestEventSource });
    Object.defineProperty(window, "RTCPeerConnection", { value: undefined });
    window.addEventListener("test-load-refresh", () => {
      for (const stream of events)
        stream.onmessage?.(new MessageEvent("message", { data: "refresh" }));
    });
  });
  let measured = measuredLoadDashboard(first, 100000, 200000);
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).searchParams.get("source") === "measured"
          ? measured
          : fixture,
    }),
  );
  await page.route("**/api/v1/history/view?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const load = query.get("metric") === "hx711_10kg:counts";
    return route.fulfill({
      json: {
        revision: "1",
        step: 60,
        anchor: third,
        latest_at: third,
        server_time: third,
        reset: true,
        buckets: [
          {
            start: Date.parse(second) / 1000,
            count: 2,
            valid: 2,
            states: load ? { uncalibrated: 2 } : { ok: 2 },
            points: [
              { date: second, value: load ? 150000 : -1 },
              { date: third, value: load ? 200000 : -2 },
            ],
          },
        ],
        records: [
          {
            date: third,
            value: load ? 200000 : -2,
            state: load ? "uncalibrated" : "ok",
          },
        ],
        page: 0,
      },
    });
  });
  await page.goto("/settings/");
  const section = page.getByRole("region", {
    name: "ロードセルの校正（実測）",
  });
  const ten = section.getByRole("region", { name: "ロードセル（10kg用）" });
  const five = section.getByRole("region", { name: "ロードセル（5kg用）" });
  await expect(ten.getByText("100,000 counts", { exact: true })).toBeVisible();
  await expect(five.getByText("200,000 counts", { exact: true })).toBeVisible();
  for (const [card, counts, kg] of [
    [ten, "100000", "2"],
    [five, "200000", "1"],
  ] as const) {
    await card
      .getByRole("button", { name: "無荷重時の値を取得", exact: true })
      .click();
    await expect(
      card.getByLabel("無荷重時の値（counts）", { exact: true }),
    ).toHaveValue(counts);
    await card.getByLabel("重りの質量（kg）").fill(kg);
    await expect(
      card.getByRole("button", { name: "荷重時の値を取得", exact: true }),
    ).toBeDisabled();
  }
  measured = measuredLoadDashboard(second, 150000, 150000);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("test-load-refresh")),
  );
  for (const card of [ten, five]) {
    await expect(
      card.getByRole("button", { name: "荷重時の値を取得", exact: true }),
    ).toBeEnabled();
    await card
      .getByRole("button", { name: "荷重時の値を取得", exact: true })
      .click();
    await expect(
      card.getByLabel("荷重時の値（counts）", { exact: true }),
    ).toHaveValue("150000");
    await card.getByRole("button", { name: "校正を保存" }).click();
    await expect(card.getByText("設定済み", { exact: true })).toBeVisible();
  }
  await expect(ten.getByText("2 kg", { exact: true })).toBeVisible();
  await expect(five.getByText("1 kg", { exact: true })).toBeVisible();
  await section.screenshot({
    path: testInfo.outputPath("load-calibration-desktop.png"),
  });
  measured = measuredLoadDashboard(third, 200000, 125000, measured.history);
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "屋根雪のようす" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "実測" }).click();
  const sensor = (name: string) =>
    page
      .locator(".sensor-card")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(
    sensor("ロードセル（10kg用）").getByRole("definition"),
  ).toHaveText("4 kg");
  await expect(
    sensor("ロードセル（5kg用）").getByRole("definition"),
  ).toHaveText("1.5 kg");
  await expect(
    page.getByText("荷重から除雪の必要性を判定する基準は設定されていません。"),
  ).toBeVisible();
  await page
    .locator(".sensor-grid")
    .screenshot({ path: testInfo.outputPath("load-calibrated-dashboard.png") });
  await page.getByRole("link", { name: "履歴", exact: true }).click();
  await page.getByLabel("グラフの項目").selectOption("hx711_10kg:counts");
  await expect(
    page.getByRole("columnheader", { name: /値.*kg/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("table").getByRole("cell", { name: "4", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("table").getByText("正常", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "計測値の推移" })
    .screenshot({ path: testInfo.outputPath("load-calibrated-history.png") });
  const filtered = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === "/api/v1/history/view" &&
      new URL(request.url()).searchParams.get("state") === "uncalibrated",
  );
  await page
    .getByRole("combobox", { name: "状態", exact: true })
    .selectOption("ok");
  await filtered;
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expect(section).toBeVisible();
  await page.reload();
  await expect(
    ten.getByLabel("無荷重時の値（counts）", { exact: true }),
  ).toHaveValue("100000");
  await expect(
    five.getByLabel("無荷重時の値（counts）", { exact: true }),
  ).toHaveValue("200000");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await ten.screenshot({
    path: testInfo.outputPath("load-calibration-mobile.png"),
  });
  await ten.getByRole("button", { name: "校正を削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(ten.getByText("未設定", { exact: true })).toBeVisible();
  await expect(five.getByText("設定済み", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "屋根雪のようす" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "実測" }).click();
  await expect(
    sensor("ロードセル（10kg用）").getByRole("definition"),
  ).toHaveText("200,000 counts");
  await expect(
    sensor("ロードセル（5kg用）").getByRole("definition"),
  ).toHaveText("1.5 kg");
});

test("validates manually supplied calibration references when live readings are unavailable", async ({
  page,
}) => {
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({ json: emptyDashboard("measured") }),
  );
  await page.goto("/settings/");
  const card = page.getByRole("region", { name: "ロードセル（5kg用）" });
  const zero = card.getByLabel("無荷重時の値（counts）", { exact: true });
  const weight = card.getByLabel("重りの質量（kg）", { exact: true });
  const loaded = card.getByLabel("荷重時の値（counts）", { exact: true });
  const save = card.getByRole("button", { name: "校正を保存" });
  await expect(
    card.getByRole("button", { name: "無荷重時の値を取得", exact: true }),
  ).toBeDisabled();
  await save.click();
  await expect(zero).toBeFocused();
  await expect(zero).toHaveAttribute("aria-invalid", "true");
  await zero.fill("-8388608");
  await save.click();
  await expect(card.getByRole("alert")).toContainText(
    "-8388607以上8388606以下の整数",
  );
  await expect(card.getByRole("alert")).toContainText("再計測");
  await zero.fill("200000");
  await weight.fill("6");
  await save.click();
  await expect(weight).toBeFocused();
  await expect(card.getByRole("alert")).toContainText("5kg以下");
  await weight.fill("1");
  await save.click();
  await expect(loaded).toBeFocused();
  await loaded.fill("8388607");
  await save.click();
  await expect(card.getByRole("alert")).toContainText(
    "-8388607以上8388606以下の整数",
  );
  await expect(card.getByRole("alert")).toContainText("再計測");
  await loaded.fill("200000");
  await save.click();
  await expect(card.getByRole("alert")).toContainText("異なる計測値");
  await loaded.fill("150000");
  await save.click();
  await expect(card.getByText("設定済み", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "校正を削除" }).click();
  await page.getByRole("button", { name: "キャンセル" }).click();
  await expect(card.getByText("設定済み", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "校正を削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(card.getByText("未設定", { exact: true })).toBeVisible();
});
