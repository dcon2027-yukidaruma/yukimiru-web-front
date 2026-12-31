import { expect, test } from "./test";

test.use({ firstVisitTour: true });

test("explains the three navigation links and remembers completion", async ({
  page,
}) => {
  await page.goto("/settings/");
  const navigation = page.getByRole("dialog", { name: "使い方" });
  const tour = page.getByRole("region", { name: "ガイドツアー" });
  const overview = navigation.getByRole("link", { name: "概要" });
  const history = navigation.getByRole("link", { name: "履歴" });
  const settings = navigation.getByRole("link", { name: "設定" });

  await expect(overview).toBeFocused();
  await expect(tour.getByText("1 / 3")).toBeVisible();
  await expect(tour.getByRole("button", { name: "戻る" })).toBeDisabled();
  await page.keyboard.press("Shift+Tab");
  await expect(tour.getByRole("button", { name: "次へ" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(overview).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tour.getByRole("button", { name: "スキップ" })).toBeFocused();

  await tour.getByRole("button", { name: "次へ" }).click();
  await expect(history).toBeFocused();
  await expect(tour.getByText("2 / 3")).toBeVisible();
  await tour.getByRole("button", { name: "戻る" }).click();
  await expect(overview).toBeFocused();
  await tour.getByRole("button", { name: "次へ" }).click();
  await tour.getByRole("button", { name: "次へ" }).click();
  await expect(settings).toBeFocused();
  await expect(tour.getByText("3 / 3")).toBeVisible();
  await tour.getByRole("button", { name: "はじめる" }).click();
  await expect(tour).toBeHidden();
  await expect(page.getByRole("button", { name: "使い方" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await expect(
    page.getByRole("link", { name: "設定", exact: true }),
  ).not.toHaveAttribute("aria-describedby");
  await expect(page).toHaveURL("/settings/");
  await page.reload();
  await expect(page.getByRole("button", { name: "使い方" })).toBeVisible();
  await expect(tour).toBeHidden();
});

test("positions the tour above mobile navigation, supports navigation and replay in dark mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/history/");
  const navigation = page.getByRole("dialog", { name: "使い方" });
  const tour = page.getByRole("region", { name: "ガイドツアー" });
  const overview = navigation.getByRole("link", { name: "概要" });
  const settings = navigation.getByRole("link", { name: "設定" });
  const next = tour.getByRole("button", { name: "次へ" });
  await expect(overview).toBeFocused();
  await expect(next).toBeInViewport();
  await expect(page.locator("dialog:modal")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "使い方", includeHidden: true }),
  ).toBeInViewport();
  expect(await tour.evaluate((panel) => panel.scrollWidth)).toBe(
    await tour.evaluate((panel) => panel.clientWidth),
  );
  expect(
    (await tour.boundingBox())!.y + (await tour.boundingBox())!.height,
  ).toBeLessThan((await overview.boundingBox())!.y);
  await next.click();
  await next.click();
  await settings.click();
  await expect(page).toHaveURL("/settings/");
  await expect(settings).toBeFocused();
  await expect(tour).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  // The highlighted link and the panel are both repositioned on resize.
  await expect
    .poll(async () => {
      const [panel, link] = await Promise.all([
        tour.boundingBox(),
        settings.boundingBox(),
      ]);
      return panel!.y - (link!.y + link!.height);
    })
    .toBeCloseTo(12, 0);
  await tour.getByRole("button", { name: "スキップ" }).click();
  await expect(tour).toBeHidden();
  await page.reload();
  const replay = page.getByRole("button", { name: "使い方" });
  await expect(replay).toBeVisible();
  await expect(tour).toBeHidden();
  await replay.click();
  await expect(overview).toBeFocused();
  await expect(tour.getByText("1 / 3")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tour).toBeHidden();
  await expect(replay).toBeFocused();
});

test("allows manual replay when local storage is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("Storage blocked");
      },
    });
  });
  await page.goto("/settings/");
  const tour = page.getByRole("region", { name: "ガイドツアー" });
  const replay = page.getByRole("button", { name: "使い方" });
  await expect(replay).toBeVisible();
  await expect(tour).toBeHidden();
  await replay.click();
  await expect(tour).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(replay).toBeFocused();
});

test("starts the 3D model after the first-visit tour is dismissed", async ({
  page,
}) => {
  const modelRequests: string[] = [];
  page.on("request", (request) => {
    if (/roof_renderer_bg\.[a-f0-9]+\.wasm$/.test(request.url())) {
      modelRequests.push(request.url());
    }
  });
  await page.goto("/");
  const tour = page.getByRole("region", { name: "ガイドツアー" });
  const model = page.getByRole("group", {
    name: /家の3Dモデル/,
    includeHidden: true,
  });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "次へ" }).click();
  await expect(model).toHaveAttribute("data-render-state", "loading");
  expect(modelRequests).toHaveLength(0);

  await tour.getByRole("button", { name: "スキップ" }).click();
  await expect(model).toHaveAttribute("data-render-state", "ready");
  expect(modelRequests).toHaveLength(1);
  await expect(model.locator("canvas")).toBeVisible();
});

test("paints the first step before loading the application scripts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/_next/static/chunks/**", (route) => route.abort());
  await page.goto("/");

  // The pre-rendered tour remains inert until the navigation can receive focus.
  const panel = page.locator('section[aria-label="ガイドツアー"]');
  const overview = page.locator('[data-tutorial-target="dashboard"]');
  await expect(panel.getByText("1 / 3")).toBeVisible();
  const mobile = (await panel.boundingBox())!;
  expect(
    (await overview.boundingBox())!.y - mobile.y - mobile.height,
  ).toBeCloseTo(12, 0);

  await page.setViewportSize({ width: 1280, height: 900 });
  const desktop = (await overview.boundingBox())!;
  expect(
    (await panel.boundingBox())!.y - desktop.y - desktop.height,
  ).toBeCloseTo(16, 0);
});
