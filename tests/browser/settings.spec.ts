import type { Locator } from "@playwright/test";
import { expect, test } from "./test";
import { fixture } from "../fixtures";

test("settings has its own route and retains separate measured and demo values", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "設定" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "設定", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const measured = page.getByRole("region", { name: "実測", exact: true });
  const demo = page.getByRole("region", { name: "デモ・再生", exact: true });
  const distance = "無積雪時の基準距離（cm）";
  const confirmation = "センサーの向きと基準距離を確認済み";
  await measured.getByLabel(distance).fill("62");
  await measured.getByLabel(confirmation).check();
  await measured.getByRole("button", { name: "保存する" }).click();
  await expect(measured.getByRole("status")).toContainText(
    "設定を保存しました",
  );
  await expect(demo.getByLabel(distance)).toBeEmpty();
  await demo.getByLabel(distance).fill("80");
  await demo.getByLabel(confirmation).check();
  await demo.getByRole("button", { name: "保存する" }).click();
  await expect(demo.getByRole("status")).toContainText("設定を保存しました");
  const response = await page.goto("/settings");
  expect(response?.status()).toBe(200);
  await expect(measured.getByLabel(distance)).toHaveValue("62");
  await expect(demo.getByLabel(distance)).toHaveValue("80");
  const remove = measured.getByRole("button", { name: "設定を削除" });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: /実測の積雪深/ });
  await expect(dialog).toHaveAccessibleDescription(/62cm.*取り消せません/);
  await expect(
    dialog.getByRole("button", { name: "キャンセル" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await expect(measured.getByLabel(distance)).toHaveValue("62");
  await remove.click();
  await dialog.getByRole("button", { name: "削除する" }).click();
  await expect(measured.getByLabel(distance)).toBeFocused();
  await expect(measured.getByLabel(distance)).toBeEmpty();
  await expect(demo.getByLabel(distance)).toHaveValue("80");
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("tabbing through settings keeps focused controls above mobile navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings/");
  const navigation = page.getByRole("navigation", { name: "サイト内の移動" });
  const demo = page.getByRole("region", { name: "デモ・再生", exact: true });
  const save = demo.getByRole("button", { name: "保存する" });
  await demo.getByRole("checkbox").press("Tab");
  await expect(save).toBeFocused();
  const bounds = (await save.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(
    (await navigation.boundingBox())!.y,
  );
});

test("settings anchors and three mobile destinations work in dark mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const response = await page.goto("/settings/#data-sources");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("region", { name: "データの出典" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open-Meteo" })).toHaveAttribute(
    "href",
    "https://open-meteo.com/",
  );
  await expect(page.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by/4.0/",
  );
  const navigation = page.getByRole("navigation", { name: "サイト内の移動" });
  await expect(navigation.getByRole("link")).toHaveCount(3);
  for (const link of await navigation.getByRole("link").all()) {
    const bounds = await link.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  for (const name of ["設定", "履歴", "概要"]) {
    const link = navigation.getByRole("link", { name, exact: true });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    const icon = link.locator("svg");
    await expect(icon).toHaveCSS(
      "fill",
      await icon.evaluate((element) => getComputedStyle(element).color),
    );
    const inactiveIcons = navigation.locator(
      'a:not([aria-current="page"]) svg',
    );
    await expect(inactiveIcons).toHaveCount(2);
    for (const inactiveIcon of await inactiveIcons.all()) {
      await expect(inactiveIcon).toHaveCSS("fill", "none");
    }
  }
});

test("navigates to the standalone history page from settings", async ({
  page,
}) => {
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/dashboard?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fulfill({ json: fixture });
  });
  await page.goto("/settings/");
  await page.getByRole("link", { name: "履歴", exact: true }).click();
  await expect(page).toHaveURL(/\/history\/$/);
  await expect(
    page.getByRole("link", { name: "履歴", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { level: 1, name: "計測の履歴" }),
  ).toBeVisible();
});

function fieldContrast(field: Locator, indicator: "border" | "outline") {
  return field.evaluate((input, indicator) => {
    // Composite the translucent Spindle colors over the surrounding surface.
    const ctx = document.createElement("canvas").getContext("2d")!;
    function paint(color: string) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    }
    function luminance() {
      const [r, g, b] = Array.from(
        ctx.getImageData(0, 0, 1, 1).data,
        (byte) => {
          const c = byte / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        },
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const layers = [];
    for (let el = input.parentElement; el; el = el.parentElement) {
      layers.push(getComputedStyle(el).backgroundColor);
    }
    layers.reverse().forEach(paint);
    const surface = luminance();
    const style = getComputedStyle(input);
    if (indicator === "border") {
      if (!parseFloat(style.borderTopWidth)) return 0;
      paint(style.backgroundColor);
      paint(style.borderTopColor);
    } else {
      if (!parseFloat(style.outlineWidth)) return 0;
      paint(style.outlineColor);
    }
    const edge = luminance();
    return (Math.max(surface, edge) + 0.05) / (Math.min(surface, edge) + 0.05);
  }, indicator);
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`distance field has distinct empty, focused and invalid states in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/settings/");
    const region = page.getByRole("region", { name: "実測", exact: true });
    const distance = region.getByLabel("無積雪時の基準距離（cm）");
    const confirmation = region.getByRole("checkbox");
    await expect(distance).toBeEmpty();
    await expect(distance).not.toBeFocused();
    await expect(distance).toHaveCSS("outline-style", "none");
    expect(await fieldContrast(distance, "border")).toBeGreaterThanOrEqual(3);
    const normalBorder = await distance.evaluate(
      (el) => getComputedStyle(el).borderTopColor,
    );

    await confirmation.press("Shift+Tab");
    await expect(distance).toBeFocused();
    await expect(distance).toHaveCSS("outline-style", "solid");
    expect(await fieldContrast(distance, "outline")).toBeGreaterThanOrEqual(3);

    await distance.fill("401");
    await confirmation.check();
    await region.getByRole("button", { name: "保存する" }).click();
    await expect(distance).not.toHaveCSS("border-top-color", normalBorder);
    expect(await fieldContrast(distance, "border")).toBeGreaterThanOrEqual(3);
  });
}
