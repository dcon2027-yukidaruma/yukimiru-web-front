import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";
import { weatherFixture } from "../weather-fixture";
import type {
  Dashboard,
  Reading,
  SensorState,
  Source,
} from "../../lib/dashboard";

const dashboardRoute = "**/api/v1/dashboard?*";
const roofWasm = /\/_next\/static\/media\/roof_renderer_bg\.[a-f0-9]+\.wasm$/;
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

test("loads simulation data, displays origin, calibration, uncertainty and readings", async ({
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
  await expect(page.getByText("データ更新あり", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("heading", { name: "データの出典" })).toHaveCount(
    0,
  );
  await expect(page.getByText("出典について")).toHaveCount(0);
  await expect(
    sourceTabs.getByRole("tab", { name: "デモ・再生" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("観測地点", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "更新する" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "センサー一覧を見る" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "3Dで屋根雪を見る" }),
  ).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "降雪・除雪の見通し" }),
  ).toHaveCount(1);
  await expect(
    page.getByText("安全性を保証するものではありません。", { exact: false }),
  ).toHaveCount(0);
  await expect(page.getByText("候補（試作）")).toHaveCount(0);
  const navigation = page.getByRole("navigation", { name: "サイト内の移動" });
  await expect(navigation.getByRole("link")).toHaveCount(3);
  await expect(
    navigation.getByRole("link", { name: "概要", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    navigation.getByRole("link", { name: "履歴", exact: true }),
  ).toHaveAttribute("href", "/history/");
  await expect(page.getByText("未校正", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("counts", { exact: true }).first()).toBeVisible();
  const sensors = page.locator(".sensor-grid");
  await expect(
    sensors.getByRole("heading", { name: "気温・湿度" }),
  ).toBeVisible();
  await expect(
    sensors.getByText(/^(AM2302|DS18B20|HC-SR04|HX711|SEN0598|ADS1115)$/),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "計測の履歴" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("img", { name: /計測値グラフ/ })).toHaveCount(0);
  await expect(page.getByText(/JST/)).toHaveCount(0);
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
    page.getByRole("heading", { name: "降雪・除雪の見通し" }),
  ).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "計測の履歴" })).toHaveCount(
    0,
  );
  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await waitForDashboard(page);
  await expect(
    page.locator(".sensor-grid").getByRole("heading", { name: "気温・湿度" }),
  ).toBeVisible();
});

test("slides the source tab underline in both directions and respects reduced motion", async ({
  page,
}) => {
  await page.goto("/");
  await waitForDashboard(page);
  const tabs = page.getByRole("group", { name: "計測データの切り替え" });
  const tablist = tabs.getByRole("tablist");
  const demo = tabs.getByRole("tab", { name: "デモ・再生" });
  const measured = tabs.getByRole("tab", { name: "実測" });
  const underline = () =>
    tablist.evaluate((element) => {
      const style = getComputedStyle(element, "::after");
      return {
        position: parseFloat(style.left) / element.clientWidth,
        width: parseFloat(style.width),
        duration: style.transitionDuration,
      };
    });

  await expect.poll(async () => (await underline()).position).toBeCloseTo(0.25);
  const initial = await underline();
  expect(initial.duration).toBe("0.22s, 0.22s");

  const delayed = Promise.withResolvers<void>();
  await page.route(dashboardRoute, async (route) => {
    if (
      new URL(route.request().url()).searchParams.get("source") === "measured"
    )
      await delayed.promise;
    await route.fallback();
  });
  await measured.click();
  await expect(page.getByText("データを読み込んでいます…")).toBeVisible();
  await expect.poll(async () => (await underline()).position).toBeCloseTo(0.75);
  await expect.poll(async () => (await underline()).width).toBe(40);

  await measured.focus();
  await page.keyboard.press("ArrowLeft");
  delayed.resolve();
  await expect(demo).toBeFocused();
  await expect.poll(async () => (await underline()).position).toBeCloseTo(0.25);
  await expect.poll(async () => (await underline()).width).toBe(initial.width);
  await waitForDashboard(page);
  await expect(page.getByRole("tabpanel")).toHaveAttribute(
    "id",
    "simulation-tabpanel",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  expect((await underline()).duration).toBe("0s");
  await measured.click();
  await expect(measured).toHaveAttribute("aria-selected", "true");
  expect((await underline()).position).toBeCloseTo(0.75);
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
  await expect(page.getByText("前回の計測値です。")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "降雪・除雪の見通し" }),
  ).toHaveCount(1);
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
    await expect(page.getByText("CRC error")).toBeVisible();
    await expect(page.getByText("未接続")).toBeVisible();
    await expect(page.getByRole("heading", { name: "計測の履歴" })).toHaveCount(
      0,
    );
  } else {
    await notifyRefresh(page);
    await waitForDashboard(page);
    await expect(
      page.locator(".sensor-grid").getByRole("heading", { name: "気温・湿度" }),
    ).toBeVisible();
  }
});

function depthDashboard(
  source: Source,
  distance: unknown,
  options: {
    status?: SensorState;
    observedAt?: string;
    stale?: boolean;
    missing?: boolean;
  } = {},
): Dashboard {
  const readings: Record<string, Reading> = { ...fixture.latest!.readings };
  if (options.missing) delete readings.hc_sr04;
  else
    readings.hc_sr04 = {
      status: options.status ?? "ok",
      values: { distance_cm: distance },
    };
  const latest = {
    ...fixture.latest!,
    source,
    observed_at: options.observedAt ?? new Date().toISOString(),
    readings,
  };
  return {
    ...fixture,
    source,
    latest,
    history: [latest],
    stale: options.stale ?? false,
    sensor_states: {
      ...fixture.sensor_states,
      hc_sr04: options.missing ? "missing" : (options.status ?? "uncalibrated"),
    },
  };
}

async function mockDepthData(page: Page) {
  if (test.info().project.name === "e2e") await mockEventStream(page);
  const beforeCalibration = new Date(Date.now() - 1_000).toISOString();
  const data = {
    simulation: depthDashboard("simulation", 25, {
      observedAt: beforeCalibration,
    }),
    measured: depthDashboard("measured", 40, { observedAt: beforeCalibration }),
  };
  await page.route(dashboardRoute, (route) => {
    const source = new URL(route.request().url()).searchParams.get("source");
    return route.fulfill({
      json: source === "measured" ? data.measured : data.simulation,
    });
  });
  return async (next: Dashboard) => {
    data[next.source] = next;
    await notifyRefresh(page);
  };
}

function sourceTab(source: Source) {
  return source === "simulation" ? "デモ・再生" : "実測";
}

async function openDepthSettings(page: Page, source: Source = "simulation") {
  if (!new URL(page.url()).pathname.startsWith("/settings")) {
    const link = page
      .getByRole("navigation", { name: "サイト内の移動" })
      .getByRole("link", { name: "設定", exact: true });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/settings\//);
  }
  await expect(
    page.getByRole("heading", { name: "設定", exact: true }),
  ).toBeVisible();
  const settings = page.getByRole("region", {
    name: sourceTab(source),
    exact: true,
  });
  await expect(settings).toBeVisible();
  return settings;
}

async function returnToDashboard(page: Page, source: Source = "simulation") {
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const tab = page.getByRole("tab", { name: sourceTab(source) });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await waitForDashboard(page);
}

async function saveDepthCalibration(
  page: Page,
  referenceDistance: number,
  source: Source = "simulation",
) {
  const settings = await openDepthSettings(page, source);
  await settings
    .getByLabel("無積雪時の基準距離（cm）")
    .fill(String(referenceDistance));
  await settings.getByRole("checkbox").check();
  await settings.getByRole("button", { name: "保存する" }).click();
  await expect(settings.getByRole("status")).toContainText(
    "設定を保存しました",
  );
  await returnToDashboard(page, source);
  await expect(page.locator(".roof-visual-details dd strong")).toHaveText(
    "計測待ち",
  );
}

async function expectSnowDepth(page: Page, depth: string) {
  await expect(page.locator(".roof-visual-details dd strong")).toHaveText(
    `${depth} cm`,
  );
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    depth,
  );
}

async function expectUnavailableDepth(page: Page, label: string) {
  await expect(page.locator(".roof-visual-details dd strong")).toHaveText(
    label,
  );
  await expect(page.locator(".roof-canvas")).toHaveAttribute(
    "data-snow-depth",
    "unavailable",
  );
}

test("3D roof snow uses actual distance, WASM, and camera controls", async ({
  page,
}) => {
  const publish = await mockDepthData(page);
  const wasmResponse = page.waitForResponse((response) =>
    roofWasm.test(response.url()),
  );
  await page.goto("/");
  await waitForDashboard(page);
  const viewport = page.getByRole("group", { name: /家の3Dモデル/ });
  const canvas = viewport.locator("canvas");
  await expect(viewport).toHaveAttribute("data-render-state", "ready");
  await expect(canvas).toBeVisible();
  expect((await wasmResponse).ok()).toBeTruthy();
  await expectUnavailableDepth(page, "未校正");
  await expect(page.getByText("仮想積雪（デモ）")).toHaveCount(0);
  await expect(page.getByLabel("仮の積雪深")).toHaveCount(0);
  await expect(page.getByText(/ドラッグやスワイプで回転/)).toHaveCount(0);

  const settings = await openDepthSettings(page);
  const baseline = settings.getByLabel("無積雪時の基準距離（cm）");
  await baseline.fill("401");
  await settings.getByRole("checkbox").check();
  await settings.getByRole("button", { name: "保存する" }).click();
  expect(
    await baseline.evaluate(
      (element: HTMLInputElement) => element.validity.valid,
    ),
  ).toBe(false);
  await expect(
    settings.getByRole("button", { name: "設定を削除" }),
  ).toHaveCount(0);
  await saveDepthCalibration(page, 120);
  await expectUnavailableDepth(page, "計測待ち");

  const roofWithoutSnow = await canvas.screenshot();
  await publish(depthDashboard("simulation", 30));
  await expectSnowDepth(page, "90");
  await expect
    .poll(async () =>
      Buffer.compare(roofWithoutSnow, await canvas.screenshot()),
    )
    .not.toBe(0);
  await expect(page.getByText("判定不可", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "左へ回転" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "右へ回転" })).toHaveCount(0);
  const firstView = await canvas.screenshot();
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(
    bounds.x + bounds.width * 0.4,
    bounds.y + bounds.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width * 0.6,
    bounds.y + bounds.height * 0.5,
    { steps: 10 },
  );
  await page.mouse.up();
  expect(Buffer.compare(firstView, await canvas.screenshot())).not.toBe(0);
  for (const name of ["拡大", "縮小", "視点を戻す"])
    await page.getByRole("button", { name }).click();
  await viewport.focus();
  const beforeKey = await canvas.screenshot();
  await page.keyboard.press("ArrowRight");
  expect(Buffer.compare(beforeKey, await canvas.screenshot())).not.toBe(0);
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown", "+", "-", "Home"])
    await page.keyboard.press(key);

  await publish(depthDashboard("simulation", 120));
  await expectSnowDepth(page, "0");
  await publish(depthDashboard("simulation", 121));
  await expectUnavailableDepth(page, "要確認");
  await publish(depthDashboard("simulation", 2));
  await expectSnowDepth(page, "118");
  await publish(depthDashboard("simulation", 1));
  await expectUnavailableDepth(page, "未取得");
  await publish(depthDashboard("simulation", 30, { missing: true }));
  await expectUnavailableDepth(page, "未取得");
  await publish(depthDashboard("simulation", 30, { status: "read_error" }));
  await expectUnavailableDepth(page, "未取得");
  await publish(depthDashboard("simulation", 30, { stale: true }));
  await expectUnavailableDepth(page, "更新なし");
  await publish(depthDashboard("simulation", 30));
  await expectSnowDepth(page, "90");

  await expect(page.getByRole("button", { name: /センサー配置/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "センサーと計測装置" }),
  ).toHaveCount(0);
  await expect(page.getByText("配置イメージ", { exact: false })).toHaveCount(0);
  await expect(page.getByText("模式図", { exact: false })).toHaveCount(0);
  await expect(page.getByLabel("装置を選ぶ")).toHaveCount(0);
  await expect(page.locator("[data-roof-marker]")).toHaveCount(0);
  await expectSnowDepth(page, "90");
});

test("roof calibration persists across reloads, stays source-specific and can be removed", async ({
  page,
}) => {
  const publish = await mockDepthData(page);
  await page.goto("/");
  await waitForDashboard(page);
  await saveDepthCalibration(page, 100);
  await publish(depthDashboard("simulation", 40));
  await expectSnowDepth(page, "60");
  await page.reload();
  await waitForDashboard(page);
  await expectSnowDepth(page, "60");
  await expect(
    (await openDepthSettings(page)).getByLabel("無積雪時の基準距離（cm）"),
  ).toHaveValue("100");
  await returnToDashboard(page, "measured");
  await waitForDashboard(page);
  await expectUnavailableDepth(page, "未校正");
  await expect(
    (await openDepthSettings(page, "measured")).getByLabel(
      "無積雪時の基準距離（cm）",
    ),
  ).toHaveValue("");
  await saveDepthCalibration(page, 80, "measured");
  await publish(depthDashboard("measured", 30));
  await expectSnowDepth(page, "50");
  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await expectSnowDepth(page, "60");
  await (
    await openDepthSettings(page)
  )
    .getByRole("button", { name: "設定を削除" })
    .click();
  await returnToDashboard(page);
  await expectUnavailableDepth(page, "未校正");
  await page.reload();
  await waitForDashboard(page);
  await expectUnavailableDepth(page, "未校正");
  await page.getByRole("tab", { name: "実測" }).click();
  await expectSnowDepth(page, "50");
});

test("3D gracefully falls back and retries unavailable WASM", async ({
  page,
}) => {
  const publish = await mockDepthData(page);
  await page.route(roofWasm, (route) => route.abort());
  await page.goto("/");
  await waitForDashboard(page);
  await saveDepthCalibration(page, 100);
  await publish(depthDashboard("simulation", 30));
  await expect(
    page.getByText(/この環境では3D表示を利用できません/),
  ).toBeVisible();
  await page.unroute(roofWasm);
  await publish(depthDashboard("simulation", 30));
  await expectSnowDepth(page, "70");
  await publish(depthDashboard("simulation", 25));
  await expectSnowDepth(page, "75");
  await page.addInitScript(() =>
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    }),
  );
  await page.reload();
  await waitForDashboard(page);
  await expect(
    page.getByText(/この環境では3D表示を利用できません/),
  ).toBeVisible();
  await expect(page.locator(".roof-visual-details dd strong")).toHaveText(
    "75 cm",
  );
  await expect(
    page.getByRole("link", { name: "積雪深の設定", exact: true }),
  ).toHaveCount(0);
  await expect(
    (await openDepthSettings(page)).getByLabel("無積雪時の基準距離（cm）"),
  ).toBeVisible();
});

test("automatically refreshes the displayed data after an ingestion notification", async ({
  page,
  request,
}, testInfo) => {
  const actualStream = testInfo.project.name === "e2e";
  await page.goto("/");
  await waitForDashboard(page);
  const temperature = page.locator(".feature-shelf dd").first();
  const initialTemperature = await temperature.innerText();
  const nextTemperature = initialTemperature.includes("33.3") ? 34.4 : 33.3;
  // Integration uses a fixed historical fixture, so a fresh initial reading is
  // supplied below when waiting for the calibrated data.
  if (actualStream) await openDepthSettings(page);
  const streamResponse = actualStream
    ? page.waitForResponse(
        (result) => result.url().includes("/api/v1/events?") && result.ok(),
      )
    : undefined;
  if (actualStream) await saveDepthCalibration(page, 100);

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
          hc_sr04: { status: "ok", values: { distance_cm: 35.5 } },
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
  if (actualStream) await expectSnowDepth(page, "64.5");
});

test("applies a Realtime DataChannel reading and recovers through SSE after disconnect", async ({
  page,
}, testInfo) => {
  // The local E2E backend deliberately runs without Cloudflare credentials.
  // Exercise the same subscriber and recovery behavior with a mocked SFU there.
  if (testInfo.project.name === "e2e") await mockEventStream(page);
  await page.addInitScript(() => {
    // Exercise the upper end of the initial connection spread deterministically.
    Math.random = () => 0.999;
    class TestChannel extends EventTarget {
      readyState = "open";
      send() {
        document.documentElement.dataset.realtimeReady = "true";
      }
    }
    class TestPeer extends EventTarget {
      connectionState = "connected";
      iceGatheringState = "complete";
      localDescription = { type: "answer", sdp: "answer" };
      async setRemoteDescription() {}
      async createAnswer() {
        return this.localDescription;
      }
      async setLocalDescription() {}
      createDataChannel() {
        const channel = new TestChannel();
        window.addEventListener("test-reading", (event) => {
          channel.dispatchEvent(
            new MessageEvent("message", {
              data: (event as CustomEvent).detail,
            }),
          );
        });
        window.addEventListener("test-realtime-disconnect", () => {
          channel.dispatchEvent(new Event("close"));
        });
        return channel;
      }
      close() {}
    }
    Object.defineProperty(window, "RTCPeerConnection", { value: TestPeer });
  });
  await page.route("**/api/v1/realtime/**", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/session"))
      return route.fulfill({
        headers,
        json: {
          token: "token",
          sessionDescription: { type: "offer", sdp: "offer" },
        },
      });
    if (path.endsWith("/answer"))
      return route.fulfill({ headers, json: { ok: true } });
    return route.fulfill({ headers, json: { channelId: 4 } });
  });
  let requests = 0;
  let snapshot = fixture;
  await page.route(dashboardRoute, (route) => {
    requests++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  await waitForDashboard(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-realtime-ready",
    "true",
    { timeout: 10_000 },
  );
  // The initial HTTP read and the one requested at readiness have completed.
  await expect.poll(() => requests).toBe(2);
  const temperature = page.locator(".feature-shelf dd").first();
  const next: Dashboard = {
    ...fixture,
    latest: {
      ...fixture.latest!,
      observed_at: "2026-12-21T00:04:00Z",
      readings: {
        ...fixture.latest!.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 33.3, humidity_percent: 80 },
        },
      },
    },
    history: [],
  };
  await page.evaluate(
    (frame) =>
      window.dispatchEvent(
        new CustomEvent("test-reading", { detail: JSON.stringify(frame) }),
      ),
    next,
  );
  await expect(temperature).toContainText("33.3");
  expect(requests).toBe(2);
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("test-reading", { detail: "heartbeat" }),
    );
    window.dispatchEvent(
      new CustomEvent("test-reading", { detail: "invalid-json" }),
    );
  });
  await expect(temperature).toContainText("33.3");
  expect(requests).toBe(2);

  snapshot = {
    ...next,
    latest: {
      ...next.latest!,
      observed_at: "2026-12-21T00:05:00Z",
      readings: {
        ...next.latest!.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 44.4, humidity_percent: 80 },
        },
      },
    },
  };
  await page.evaluate(() =>
    window.dispatchEvent(new Event("test-realtime-disconnect")),
  );
  await expect(temperature).toContainText("44.4");
  await expect.poll(() => requests).toBeGreaterThan(2);
});

test("keeps the dashboard usable while Realtime rejects new connections", async ({
  page,
}, testInfo) => {
  await mockEventStream(page);
  await page.clock.setFixedTime(new Date(weatherFixture.fetched_at!));
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ json: weatherFixture }),
  );
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  let attempts = 0;
  await page.route("**/api/v1/realtime/session", (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Expose-Headers": "Retry-After",
      "Retry-After": "12",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    attempts++;
    return route.fulfill({ status: 429, headers, json: { error: "busy" } });
  });
  let snapshot = fixture;
  await page.route(dashboardRoute, (route) =>
    route.fulfill({ json: snapshot }),
  );
  await page.goto("/");
  await waitForDashboard(page);
  await expect.poll(() => attempts).toBe(1);
  snapshot = {
    ...fixture,
    latest: {
      ...fixture.latest!,
      readings: {
        ...fixture.latest!.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 22.2, humidity_percent: 70 },
        },
      },
    },
  };
  await notifyRefresh(page);
  await expect(page.locator(".feature-shelf dd").first()).toContainText("22.2");
  expect(attempts).toBe(1);
  const screenshot = testInfo.outputPath("realtime-overload-fallback.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("realtime-overload-fallback", {
    path: screenshot,
    contentType: "image/png",
  });
});
