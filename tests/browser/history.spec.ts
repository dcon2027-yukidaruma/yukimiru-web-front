import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";
import type { Dashboard, Source } from "../../lib/dashboard";

const dashboardRoute = "**/api/v1/dashboard?*";

test("history is a dedicated measurement page in both modes", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "integration") {
    await page.route(dashboardRoute, async (route) => {
      const source = new URL(route.request().url()).searchParams.get(
        "source",
      ) as Source;
      await route.fulfill({
        json: source === "simulation" ? fixture : emptyDashboard(source),
      });
    });
  }
  await page.goto("/history/");
  await expect(
    page.getByRole("heading", { level: 1, name: "計測の履歴" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "履歴", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText(/取得済み [1-9]\d*件/)).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: "取得状態" }),
  ).toBeVisible();
  await page.getByLabel("グラフの項目").selectOption("hc_sr04:distance_cm");
  await expect(
    page.getByRole("heading", { name: "超音波距離 / 距離" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "実測", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "実測", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("heading", { name: "計測値の推移" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "屋根雪のようす" }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "実測", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "計測の履歴" })).toHaveCount(
    0,
  );
});
test("history exposes time, state, missing values and pagination on mobile", async ({
  page,
}) => {
  const samples = Array.from({ length: 30 }, (_, index) => ({
    ...fixture.latest!,
    observed_at: new Date(Date.UTC(2026, 11, 21, 0, index)).toISOString(),
    readings:
      index === 29
        ? {
            ...fixture.latest!.readings,
            am2302: { status: "read_error", error: "取得失敗" },
          }
        : fixture.latest!.readings,
  }));
  const data: Dashboard = { ...fixture, history: samples };
  await page.route(dashboardRoute, (route) => route.fulfill({ json: data }));
  const ordered = [...samples].reverse();
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/history?*", async (route) => {
    const url = new URL(route.request().url());
    const after = url.searchParams.get("cursor");
    const headers = { "Access-Control-Allow-Origin": "*" };
    return route.fulfill({
      headers,
      json: {
        samples: after ? ordered.slice(20) : ordered.slice(0, 20),
        next: after ? null : "next-key",
        latest: after ? null : ordered[0],
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/history/");
  await expect(page.getByRole("img", { name: /計測値グラフ/ })).toBeVisible();
  await expect(page.getByText(/取得済み 30件/)).toHaveCount(0);
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(26);
  await expect(table.getByRole("row").nth(1)).toContainText("09:29:00");
  await expect(table.getByRole("row").nth(1)).toContainText("取得失敗");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(page.getByText("26–30 / 30件")).toBeVisible();
  await page.getByRole("button", { name: "前へ" }).click();
  await page
    .getByRole("combobox", { name: "状態", exact: true })
    .selectOption("read_error");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table.getByRole("row").nth(1)).toContainText("―");
  await page
    .getByRole("combobox", { name: "状態", exact: true })
    .selectOption("all");
  await page.getByLabel("グラフの項目").selectOption("ds18b20:temperature_c");
  await expect(page.getByText("表示できる履歴がありません。")).toBeVisible();
  await page.getByRole("button", { name: "開始日 指定なし" }).click();
  await page.getByRole("button", { name: "2026年12月22日火曜日" }).click();
  await page.getByRole("button", { name: "終了日 指定なし" }).click();
  await page.getByRole("button", { name: "2026年12月21日月曜日" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "開始日は終了日以前" }),
  ).toBeVisible();
  await expect(page.getByText("該当する記録がありません。")).toHaveCount(0);
  await expect(page.getByLabel("計測の集計")).toHaveCount(0);
  await page.getByRole("button", { name: "期間を解除" }).click();
  await page.getByLabel("グラフの項目").selectOption("am2302:humidity_percent");
  await expect(page.getByRole("img", { name: /計測値グラフ/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("history dots stay round when the chart is resized", async ({
  page,
}, testInfo) => {
  const headers = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({ status: 404, headers }),
  );
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      headers,
      json: {
        samples: [...fixture.history].sort((a, b) =>
          b.observed_at.localeCompare(a.observed_at),
        ),
        next: null,
        latest: fixture.latest,
      },
    }),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/history/");
  await page.getByRole("tab", { name: "デモ・再生" }).click();
  await page.getByLabel("表示データ").selectOption("replay");
  await expect(page.getByLabel("計測の集計")).toContainText("有効な計測値3件");
  const chart = page.getByRole("img", { name: /計測値グラフ/ });
  await expect(chart).toBeVisible();

  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await chart.scrollIntoViewIfNeeded();
    const hitTests = await chart.evaluate((svg) => {
      const line = svg.querySelector<SVGPathElement>(".plot-line")!;
      const dots = svg.querySelector<SVGPathElement>(".plot-dot")!;
      const center = line
        .getPointAtLength(line.getTotalLength())
        .matrixTransform(line.getScreenCTM()!);
      const hitsDot = (x: number, y: number) =>
        document.elementFromPoint(center.x + x, center.y + y) === dots;
      return {
        inside: [hitsDot(3, 0), hitsDot(-3, 0), hitsDot(0, 3), hitsDot(0, -3)],
        outside: [
          hitsDot(5, 0),
          hitsDot(-5, 0),
          hitsDot(0, 5),
          hitsDot(0, -5),
          hitsDot(3.5, 3.5),
        ],
      };
    });
    expect(hitTests.inside).toEqual([true, true, true, true]);
    expect(hitTests.outside).toEqual([false, false, false, false, false]);
    await page.locator(".chart").screenshot({
      path: testInfo.outputPath(`history-round-dots-${width}.png`),
    });
  }
});
