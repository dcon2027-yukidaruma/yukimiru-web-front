import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";

const dashboardRoute = "**/api/v1/dashboard?*";
const api = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

async function waitForDashboard(page: Page) {
  await expect(
    page.getByRole("heading", { name: "現在の計測値" }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === "integration") {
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
  await page.getByRole("tab", { name: "実測" }).click();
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
  await page.getByRole("button", { name: "更新する" }).click();
  await waitForDashboard(page);
  await page.route(dashboardRoute, (route) =>
    route.fulfill({ status: 503, body: "offline" }),
  );
  await page.getByRole("button", { name: "更新する" }).click();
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
  await page.getByRole("button", { name: "更新する" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toHaveCount(0);
});

test("mobile theme and readable layout", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await waitForDashboard(page);
  await page.getByLabel("テーマ").selectOption("dark");
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByLabel("テーマ").selectOption("light");
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "light");
});

test("rejects malformed data and recovers with source-specific data", async ({
  page,
}, testInfo) => {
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
    await page.getByRole("button", { name: "更新する" }).click();
    await expect(page.getByText("候補日の情報がありません。")).toBeVisible();
    await expect(page.getByText("CRC error")).toBeVisible();
    await expect(page.getByText("未接続")).toBeVisible();
    await page.getByLabel("グラフの項目").selectOption("ds18b20:temperature_c");
    await expect(page.getByText("表示できる履歴がありません。")).toBeVisible();
  } else {
    await page.getByRole("button", { name: "更新する" }).click();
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
