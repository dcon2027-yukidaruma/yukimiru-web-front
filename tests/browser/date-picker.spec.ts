import { expect, test } from "./test";
import { fixture } from "../fixtures";

test("the date calendar floats on desktop and expands within the mobile page", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(fixture.latest!.observed_at));
  await page.route("**/api/v1/history/view?*", (route) =>
    route.fulfill({
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { latest: fixture.latest, samples: fixture.history, next: null },
    }),
  );
  await page.goto("/history/");
  const start = page.getByRole("button", { name: /^開始日 / });
  const end = page.getByRole("button", { name: /^終了日 / });
  const calendar = page.getByRole("dialog", { name: "開始日のカレンダー" });
  await start.click();
  await expect(calendar).toBeVisible();
  await expect(calendar).toHaveCSS("position", "absolute");
  const desktopBounds = (await calendar.boundingBox())!;
  expect(desktopBounds.x).toBeGreaterThanOrEqual(0);
  expect(desktopBounds.x + desktopBounds.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  const defaultDay = calendar.getByRole("button", {
    name: "2026年12月21日月曜日",
  });
  await expect(defaultDay).toBeFocused();
  await expect(defaultDay).toHaveAttribute("aria-current", "date");
  await expect(defaultDay).toHaveCSS("box-shadow", /inset.*2px|2px.*inset/);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(start).toHaveText("2026/12/22（火）");
  const clearPeriod = page.getByRole("button", { name: "期間を解除" });
  // The data refresh can move the entire filter row between browser calls.
  const centers = await clearPeriod.evaluate((button) =>
    Array.from(
      button.parentElement!.querySelectorAll("select, button"),
      (control) => {
        const { y, height } = control.getBoundingClientRect();
        return y + height / 2;
      },
    ),
  );
  expect(centers).toHaveLength(4);
  for (const center of centers.slice(0, 3)) {
    expect(center).toBeCloseTo(centers[3], 0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await start.click();
  await expect(calendar).toHaveCSS("position", "static");
  const mobileBounds = (await calendar.boundingBox())!;
  expect(mobileBounds.width).toBeGreaterThan(300);
  const selectedDay = calendar.getByRole("button", {
    name: "2026年12月22日火曜日",
  });
  await expect(selectedDay).toHaveAttribute("aria-pressed", "true");
  await expect(selectedDay).toHaveCSS("border-radius", "50%");
  const selectedColor = await selectedDay.evaluate(
    (element) => getComputedStyle(element).color,
  );
  await calendar.getByRole("button", { name: "2026年12月20日日曜日" }).click();
  await start.click();
  await expect(
    calendar.getByRole("button", { name: "2026年12月20日日曜日" }),
  ).toHaveCSS("color", selectedColor);
  await calendar.getByRole("button", { name: "次の月" }).click();
  await expect(calendar.getByRole("grid", { name: "2027 / 01" })).toBeVisible();
  await end.click();
  await expect(calendar).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "終了日のカレンダー" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(end).toBeFocused();
  const { endBottom, clearTop } = await clearPeriod.evaluate((button) => ({
    endBottom: button
      .previousElementSibling!.querySelector("button")!
      .getBoundingClientRect().bottom,
    clearTop: button.getBoundingClientRect().top,
  }));
  expect(clearTop).toBeGreaterThanOrEqual(endBottom);
  await clearPeriod.focus();
  await page.keyboard.press("Enter");
  await expect(clearPeriod).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
