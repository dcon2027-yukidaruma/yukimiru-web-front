import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";
import type { Dashboard } from "../../lib/dashboard";

const dashboardRoute = "**/api/v1/dashboard?*";
const api = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

async function waitForDashboard(page: Page) {
  await expect(
    page.getByRole("heading", { name: "現在の計測値" }),
  ).toBeVisible();
}

async function mockEventStream(page: Page) {
  await page.addInitScript(() => {
    const streams = new Set<TestEventSource>();
    class TestEventSource {
      onmessage?: (event: MessageEvent) => void;
      constructor() {
        streams.add(this);
      }
      close() {
        streams.delete(this);
      }
    }
    Object.defineProperty(window, "EventSource", { value: TestEventSource });
    window.addEventListener("test-dashboard-refresh", () => {
      for (const stream of streams) {
        stream.onmessage?.(new MessageEvent("message", { data: "refresh" }));
      }
    });
  });
}

async function notifyRefresh(page: Page) {
  await page.evaluate(() =>
    window.dispatchEvent(new Event("test-dashboard-refresh")),
  );
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === "integration") {
    await mockEventStream(page);
    await page.route(dashboardRoute, async (route) => {
      const source = new URL(route.request().url()).searchParams.get("source");
      await route.fulfill({
        json: source === "measured" ? emptyDashboard("measured") : fixture,
      });
    });
  }
});

test("loads simulation data, displays origin, calibration, uncertainty and chart history", async ({
  page,
  request,
}, testInfo) => {
  if (testInfo.project.name === "e2e") {
    const response = await request.get(
      `${api}/api/v1/dashboard?device_id=roof-01&source=simulation`,
    );
    expect(response.ok()).toBeTruthy();
    const dashboard = await response.json();
    expect(dashboard.latest?.readings?.am2302?.status).toBe("ok");
    expect(dashboard.history.length).toBeGreaterThanOrEqual(2);
    expect(dashboard.stale).toBe(false);
  }
  await page.goto("/");
  await waitForDashboard(page);
  const sourceTabs = page.getByRole("group", { name: "計測データの切り替え" });
  await expect(sourceTabs.getByRole("tab")).toHaveCount(2);
  await expect(page.getByText("データの種類")).toHaveCount(0);
  await expect(page.locator(".mode-notice")).toHaveCount(0);
  await expect(
    sourceTabs.getByRole("tab", { name: "デモ・再生" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("観測地点", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "更新する" })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "3Dで屋根雪を見る" }),
  ).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "除雪候補日" })).toBeVisible();
  await expect(
    page.getByText("安全性を保証するものではありません。"),
  ).toBeVisible();
  await expect(
    page.getByText("仮定の予報シナリオ（デモ）").first(),
  ).toBeVisible();
  await expect(page.getByText("候補（試作）").first()).toBeVisible();
  const days = page
    .getByRole("list", { name: "候補日を選ぶ" })
    .getByRole("button");
  await days.first().focus();
  await page.keyboard.press("Tab");
  await expect(days.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(days.nth(1)).toHaveAttribute("aria-pressed", "true");
  await days.last().click();
  await expect(days.last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".candidate-detail")).toContainText("選択日");
  await page.getByRole("link", { name: "計測値", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "計測値", exact: true }),
  ).toHaveAttribute("aria-current", "location");
  await expect(page.getByText("未校正", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("counts", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /計測値グラフ/ })).toBeVisible();
  await page.getByText(/記録の一覧を見る/).click();
  await expect(page.getByRole("table")).toBeVisible();
  const temp = page.getByLabel("グラフの項目");
  await temp.selectOption("hx711_10kg:counts");
  await expect(page.getByRole("img", { name: /ロードセル/ })).toBeVisible();
  await sourceTabs.getByRole("tab", { name: "デモ・再生" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(sourceTabs.getByRole("tab", { name: "実測" })).toBeFocused();
  await expect(sourceTabs.getByRole("tab", { name: "実測" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await waitForDashboard(page);
  await expect(page.getByText(/まだ計測データがありません/)).toBeVisible();
  await expect(
    page.getByText("新しい計測がないため、判定できません。"),
  ).toBeVisible();
  await expect(page.getByText("表示できる履歴がありません。")).toBeVisible();
  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await waitForDashboard(page);
  await expect(page.getByRole("img").first()).toBeVisible();
});

test("shows refresh failure without silently losing previous values, then recovers", async ({
  page,
}) => {
  if (test.info().project.name === "e2e") await mockEventStream(page);
  await page.route(dashboardRoute, (route) => route.abort());
  await page.goto("/");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toContainText("通信環境やサーバーをご確認ください。");
  await page.unroute(dashboardRoute); // restore integration boundary below if needed
  // Reuse the same integration fixture after simulating the transport failure.
  if (test.info().project.name === "integration")
    await page.route(dashboardRoute, (route) =>
      route.fulfill({ json: fixture }),
    );
  await notifyRefresh(page);
  await waitForDashboard(page);
  await page.route(dashboardRoute, (route) =>
    route.fulfill({ status: 503, body: "offline" }),
  );
  await notifyRefresh(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toContainText("前回取得したデータを表示しています。");
  await expect(page.getByText("更新なし・要確認")).toBeVisible();
  await expect(
    page.getByText("新しい計測がないため、判定できません。"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "現在の計測値" }),
  ).toBeVisible();
  await page.unroute(dashboardRoute);
  if (test.info().project.name === "integration")
    await page.route(dashboardRoute, (route) =>
      route.fulfill({ json: fixture }),
    );
  await notifyRefresh(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toHaveCount(0);
});

test("follows the system theme and keeps a readable mobile layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await waitForDashboard(page);
  const sourceTabs = page.getByRole("group", { name: "計測データの切り替え" });
  await expect(
    sourceTabs.getByRole("tab", { name: "デモ・再生" }),
  ).toBeVisible();
  await expect(sourceTabs.getByRole("tab", { name: "実測" })).toBeVisible();
  await expect(page.locator(".mode-notice")).toHaveCount(0);
  await expect(page.getByLabel("テーマ", { exact: true })).toHaveCount(0);
  await expect(page.locator(".shell")).toHaveCSS(
    "background-color",
    "rgb(20, 30, 37)",
  );
  await expect(page.locator(".shell")).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator(".shell")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator(".shell")).toHaveCSS("color", "rgb(8, 18, 26)");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("rejects malformed data and recovers with source-specific data", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "e2e") await mockEventStream(page);
  await page.route(dashboardRoute, (route) =>
    route.fulfill({ json: { ...fixture, source: "measured" } }),
  );
  await page.goto("/");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toBeVisible();
  await page.unroute(dashboardRoute);
  if (testInfo.project.name === "integration") {
    await page.route(dashboardRoute, (route) =>
      route.fulfill({ json: { ...fixture, candidates: [] } }),
    );
    await notifyRefresh(page);
    await expect(page.getByText("候補日の情報がありません。")).toBeVisible();
    await expect(page.getByText("CRC error")).toBeVisible();
    await expect(page.getByText("未接続")).toBeVisible();
    await page.getByLabel("グラフの項目").selectOption("ds18b20:temperature_c");
    await expect(page.getByText("表示できる履歴がありません。")).toBeVisible();
  } else {
    await notifyRefresh(page);
    await waitForDashboard(page);
    await expect(page.getByRole("img").first()).toBeVisible();
  }
});

test("3D roof snow uses WASM, supports camera rotation and schematic sensors", async ({
  page,
}) => {
  const wasmResponse = page.waitForResponse((response) =>
    response.url().endsWith("/wasm/roof_snow.wasm"),
  );
  await page.goto("/");
  await waitForDashboard(page);
  expect((await wasmResponse).ok()).toBeTruthy();
  const viewport = page.getByRole("group", { name: /家の3Dモデル/ });
  const canvas = viewport.locator("canvas");
  await expect(viewport).toHaveAttribute("data-render-state", "ready");
  await expect(canvas).toBeVisible();
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "40",
  );
  const firstView = await canvas.screenshot();
  await page.getByRole("button", { name: "右へ回転" }).click();
  expect(Buffer.compare(firstView, await canvas.screenshot())).not.toBe(0);
  for (const name of ["左へ回転", "拡大", "縮小", "視点を戻す"])
    await page.getByRole("button", { name }).click();
  await viewport.focus();
  for (const key of [
    "ArrowRight",
    "ArrowLeft",
    "ArrowUp",
    "ArrowDown",
    "+",
    "-",
    "Home",
  ])
    await page.keyboard.press(key);
  const depth = page.getByLabel("仮の積雪深");
  await depth.fill("90");
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "90",
  );
  await expect(page.getByText("仮想基準以上・要検討")).toBeVisible();
  await depth.fill("0");
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "0",
  );
  await expect(page.getByText("仮想基準未満")).toBeVisible();
  await page.getByRole("button", { name: "センサー配置" }).click();
  await expect(
    page.getByRole("heading", { name: "センサーと計測装置" }),
  ).toBeVisible();
  await expect(page.getByText("配置イメージ", { exact: false })).toHaveCount(0);
  await expect(page.getByText("模式図", { exact: false })).toHaveCount(0);
  await page.getByLabel("装置を選ぶ").selectOption("hx711_10kg");
  await expect(page.locator(".roof-marker-detail")).toContainText(
    "ロードセル 10kg用",
  );
  await page.locator("[data-roof-marker='pi']").click();
  await expect(page.getByLabel("装置を選ぶ")).toHaveValue("pi");
  await page.getByRole("button", { name: "仮想積雪" }).click();
  await depth.fill("40");
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "40",
  );
  await page.getByRole("tab", { name: "実測" }).click();
  await waitForDashboard(page);
  await expect(page.getByText("判定不可", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "仮想積雪（デモ）" }),
  ).toBeVisible();
});

test("3D gracefully falls back and retries unavailable WASM", async ({
  page,
}) => {
  await page.route("**/wasm/roof_snow.wasm", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText(/積雪の描画を読み込めません/)).toBeVisible();
  await page.unroute("**/wasm/roof_snow.wasm");
  await page.getByLabel("仮の積雪深").fill("75");
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "75",
  );
  await page.addInitScript(() =>
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    }),
  );
  await page.reload();
  await expect(
    page.getByText(/この環境では3D表示を利用できません/),
  ).toBeVisible();
  await expect(page.getByLabel("仮の積雪深")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "現在の計測値" }),
  ).toBeVisible();
});

test("automatically refreshes the displayed data after an ingestion notification", async ({
  page,
  request,
}, testInfo) => {
  const actualStream = testInfo.project.name === "e2e";
  const streamResponse = actualStream
    ? page.waitForResponse(
        (result) => result.url().includes("/api/v1/events?") && result.ok(),
      )
    : undefined;
  await page.goto("/");
  await waitForDashboard(page);
  const temperature = page.locator(".feature-shelf dd").first();
  const initialTemperature = await temperature.innerText();
  const nextTemperature = initialTemperature.includes("33.3") ? 34.4 : 33.3;

  if (streamResponse) {
    const stream = await streamResponse;
    expect(stream.headers()["content-type"]).toContain("text/event-stream");
    const initial = await request.get(
      `${api}/api/v1/dashboard?device_id=roof-01&source=simulation`,
    );
    const data: Dashboard = await initial.json();
    const token = process.env.YUKIMIRU_INGEST_TOKEN;
    const response = await request.post(`${api}/api/v1/readings`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      data: {
        device_id: "roof-01",
        source: "simulation",
        observed_at: new Date().toISOString(),
        readings: {
          ...data.latest?.readings,
          am2302: {
            status: "ok",
            values: { temperature_c: nextTemperature, humidity_percent: 80 },
          },
        },
      },
    });
    expect(response.ok()).toBeTruthy();
  } else {
    await page.route(dashboardRoute, (route) =>
      route.fulfill({
        json: {
          ...fixture,
          latest: {
            ...fixture.latest,
            readings: {
              ...fixture.latest!.readings,
              am2302: {
                status: "ok",
                values: {
                  temperature_c: nextTemperature,
                  humidity_percent: 80,
                },
              },
            },
          },
        },
      }),
    );
    await notifyRefresh(page);
  }
  await expect(temperature).toContainText(String(nextTemperature), {
    timeout: 10_000,
  });
});
