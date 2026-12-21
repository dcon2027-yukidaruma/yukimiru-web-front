import { expect, test } from "./test";
import { fixture } from "../fixtures";

test("numbered history pagination supports direct navigation and fits narrow screens", async ({
  page,
}) => {
  const samples = Array.from({ length: 300 }, (_, index) => ({
    ...fixture.latest!,
    observed_at: new Date(Date.UTC(2026, 11, 21, 0, index)).toISOString(),
  }));
  const ordered = samples.toReversed();
  await page.route("**/api/v1/history?*", (route) => {
    const cursor = Number(
      new URL(route.request().url()).searchParams.get("cursor") ?? 0,
    );
    const next = cursor + 100;
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        samples: ordered.slice(cursor, next),
        next: next < ordered.length ? String(next) : null,
        latest: cursor === 0 ? ordered[0] : null,
      },
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/history/");
  const navigation = page.getByRole("navigation", {
    name: "記録のページネーション",
  });
  await expect(navigation.getByRole("button", { name: "前へ" })).toBeDisabled();
  await expect(navigation.getByRole("button")).toHaveCount(9);
  await navigation.getByRole("button", { name: "6ページ目" }).click();
  await expect(
    navigation.getByRole("button", { name: "6ページ目" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("126–150 / 300件")).toBeVisible();
  await expect(navigation.getByText("…", { exact: true })).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(navigation.getByRole("button")).toHaveCount(5);
  await expect(
    navigation.getByRole("button", { name: "6ページ目" }),
  ).toHaveAttribute("aria-current", "page");
  const next = navigation.getByRole("button", { name: "次へ" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(
    navigation.getByRole("button", { name: "7ページ目" }),
  ).toHaveAttribute("aria-current", "page");
  await navigation.getByRole("button", { name: "12ページ目" }).click();
  await expect(next).toBeDisabled();
  await expect(page.getByText("276–300 / 300件")).toBeVisible();
  await navigation
    .getByRole("button", { name: "1ページ目", exact: true })
    .click();
  await expect(navigation.getByRole("button", { name: "前へ" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
