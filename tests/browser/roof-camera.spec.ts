import { expect, test } from "./test";
import { fixture } from "../fixtures";

test.use({ hasTouch: true, viewport: { width: 320, height: 844 } });

test("a narrow touchscreen can rotate the roof in all four directions by tapping", async ({
  page,
}) => {
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({ json: fixture }),
  );
  await page.goto("/");
  const controls = page.getByRole("group", { name: "3D視点の操作" });
  const toggle = controls.getByRole("button", { name: "視点", exact: true });
  const canvas = page
    .getByRole("group", { name: /家の3Dモデル/ })
    .locator("canvas");
  await expect(toggle).toBeEnabled();
  await toggle.tap();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  for (const name of ["左へ回転", "右へ回転", "上へ回転", "下へ回転"]) {
    const button = controls.getByRole("button", { name });
    await expect(button).toHaveText(name);
    await expect(button).toBeInViewport({ ratio: 1 });
    const before = await canvas.screenshot();
    await button.tap();
    await expect
      .poll(async () => Buffer.compare(before, await canvas.screenshot()))
      .not.toBe(0);
  }
  await toggle.tap();
  await expect(controls.getByRole("button", { name: /へ回転/ })).toHaveCount(0);
  await controls.getByRole("button", { name: "視点を戻す" }).tap();
});
