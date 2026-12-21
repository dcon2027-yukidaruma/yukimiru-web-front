import { expect, test } from "./test";
import { fixture } from "../fixtures";

test("the date calendar floats on desktop and expands within the mobile page", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(fixture.latest!.observed_at));
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { latest: fixture.latest, samples: fixture.history, next: null },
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
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(start).toHaveText("2026/12/22（火）");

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
  await calendar.getByRole("button", { name: "次の月" }).click();
  await expect(calendar.getByRole("grid", { name: "2027 / 01" })).toBeVisible();
  await end.click();
  await expect(calendar).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "終了日のカレンダー" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(end).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
