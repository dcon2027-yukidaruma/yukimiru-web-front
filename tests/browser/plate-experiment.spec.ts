import { fixture } from "../fixtures";
import { measuredLoadDashboard } from "../load-cell-fixture";
import { weatherFixture } from "../weather-fixture";
import { expect, test } from "./test";

test.use({ replayMode: false });

test("isolates the plate experiment from demo data and reacts to new readings and weather", async ({
  page,
}, testInfo) => {
  const first = "2026-12-21T00:00:00Z";
  await page.clock.setFixedTime(new Date(first));
  await page.addInitScript(() => {
    class RefreshStream {
      onmessage?: (event: MessageEvent) => void;
      refresh = () =>
        this.onmessage?.(new MessageEvent("message", { data: "refresh" }));
      constructor() {
        window.addEventListener("plate-refresh", this.refresh);
      }
      close() {
        window.removeEventListener("plate-refresh", this.refresh);
      }
    }
    Object.defineProperty(window, "EventSource", { value: RefreshStream });
    Object.defineProperty(window, "RTCPeerConnection", { value: undefined });
  });
  let measured = measuredLoadDashboard(first, 8388607, 600);
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).searchParams.get("source") === "measured"
          ? measured
          : fixture,
    }),
  );
  // The partial hour ending at 10:00 JST must not count toward the next 72.
  const dry = {
    ...weatherFixture,
    hours: weatherFixture.hours!.map((hour, i) => ({
      ...hour,
      snowfall_cm: i === 0 ? 50 : 0,
    })),
    later_hours: weatherFixture.later_hours!.map((hour) => ({
      ...hour,
      snowfall_cm: 0,
      temperature_c: -2,
    })),
  };
  let weather = dry;
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ json: weather }),
  );
  await page.goto("/");
  const demo = page.getByRole("tab", { name: "デモ・再生" });
  const live = page.getByRole("tab", { name: "実測" });
  const panel = page.getByRole("region", { name: "受け板の荷重予測" });
  const result = panel.getByRole("status");
  const calculate = panel.getByRole("button", { name: "暫定値で試算" });
  await expect(page.getByLabel("表示データ")).toHaveValue("demo");
  await expect(panel).toHaveCount(0);
  await live.click();
  await panel.getByLabel("受け板のみ（counts）").fill("100");
  const loaded = panel.getByLabel("中央に載せた時（counts）");
  await loaded.fill("100");
  await panel.getByLabel("基準荷重（kg）").fill("1.24");
  await panel.getByLabel("試算の目安（kg）").fill("1");
  await calculate.click();
  await expect(panel.getByRole("alert")).toContainText("入力を確認");
  await loaded.fill("1100");
  await calculate.click();
  await expect(result).toHaveText("72時間以内に目安に達しない見込み");
  await expect(panel.getByRole("definition")).toHaveText([
    "0.62 kg",
    "1.00 kg",
    "0.00 cm",
  ]);
  const cell = page.locator(".sensor-card").filter({
    has: page.getByRole("heading", { name: "ロードセル（5kg用）" }),
  });
  await expect(cell.getByRole("definition")).toHaveText("600 counts");
  await panel.screenshot({ path: testInfo.outputPath("plate-desktop.png") });

  await demo.click();
  await expect(panel).toHaveCount(0);
  await page.getByLabel("表示データ").selectOption("replay");
  await expect(panel).toHaveCount(0);
  weather = { ...dry, later_hours: [] };
  await live.click();
  await expect(result).toContainText("試算を保留");
  await expect(result).toContainText("72時間分の連続した降雪量と気温");
  await expect(panel.getByRole("definition")).toHaveText([
    "0.62 kg",
    "1.00 kg",
    "—",
  ]);

  await demo.click();
  weather = {
    ...dry,
    hours: dry.hours.map((hour, i) => ({
      ...hour,
      snowfall_cm: i === 1 ? 50 : 0,
    })),
  };
  await live.click();
  await expect(result).toContainText("11:00ごろに目安に達する見込み");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await panel.screenshot({ path: testInfo.outputPath("plate-mobile.png") });
  await expect(
    panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);

  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("plate-refresh")));
  measured = measuredLoadDashboard("2026-12-21T00:01:00Z", 0, 1101);
  await refresh();
  await expect(result).toContainText("試算を保留");
  await expect(result).toContainText("範囲を外れています");
  measured = measuredLoadDashboard("2026-12-21T00:02:00Z", 0, 1100);
  await refresh();
  await expect(result).toHaveText("現在の換算値が目安以上");
  await panel.getByRole("button", { name: "設定を変更" }).click();
  await expect(loaded).toHaveValue("1100");
  await loaded.fill("2100");
  await panel.getByRole("button", { name: "キャンセル" }).click();
  await expect(result).toHaveText("現在の換算値が目安以上");
  await panel.getByRole("button", { name: "設定を消去" }).click();
  await expect(loaded).toHaveValue("");
  await panel.getByText("設定ファイルから入力").click();
  const upload = panel.getByLabel("この端末の試算用JSON", { exact: false });
  const config = {
    experiment: "roof-01/hx711_5kg/central-v1",
    zeroCounts: 100,
    loadedCounts: 1100,
    tareCounts: 600,
    referenceKg: 1.24,
    thresholdKg: 1,
  };
  await upload.setInputFiles({
    name: "other.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(panel.getByRole("alert")).toBeVisible();
  await upload.setInputFiles({
    name: "experiment.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(config)),
  });
  await expect(loaded).toHaveValue("1100");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await calculate.click();
  await expect(panel).toContainText("ゼロ点を補正済み");
  await expect(panel).toContainText("0.62 kg");
  await panel.getByRole("button", { name: "設定を消去" }).click();
  await demo.click();
  await live.click();
  await expect(calculate).toBeVisible();
  await expect(result).toHaveCount(0);
});
