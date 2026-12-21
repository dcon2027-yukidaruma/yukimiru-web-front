import { expect, test } from "./test";
import { emptyDashboard, fixture } from "../fixtures";

test("desktop navigation labels share a baseline on every page", async ({
  page,
}) => {
  for (const path of ["/", "/history/", "/settings/"]) {
    await page.goto(path);
    const navigation = page.getByRole("navigation", { name: "サイト内の移動" });
    await expect(navigation.locator('[aria-current="page"]')).toHaveAttribute(
      "href",
      path,
    );

    const baselines = await navigation.locator("a span").evaluateAll((labels) =>
      labels.map((label) => {
        const marker = document.createElement("span");
        marker.style.cssText =
          "display: inline-block; width: 0; height: 0; vertical-align: baseline";
        label.append(marker);
        const baseline = marker.getBoundingClientRect().top;
        marker.remove();
        return baseline;
      }),
    );
    expect(baselines).toHaveLength(3);
    expect(Math.max(...baselines) - Math.min(...baselines)).toBeLessThan(0.5);
  }
});

test("static pages and their Flight payloads are independently accessible", async ({
  request,
}) => {
  for (const path of [
    "/",
    "/settings",
    "/settings/",
    "/history",
    "/history/",
  ]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
  }

  for (const path of [
    "/index.txt",
    "/settings/index.txt",
    "/settings/__next._tree.txt",
    "/history/index.txt",
    "/history/__next._tree.txt",
  ]) {
    const response = await request.get(`${path}?_rsc=test`, {
      headers: { RSC: "1" },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/plain");
    expect(await response.text()).not.toMatch(/^\s*<!doctype html/i);
    expect((await response.body()).length).toBeGreaterThan(0);
  }
  expect((await request.get("/missing/index.txt?_rsc=test")).status()).toBe(
    404,
  );
});

test("links and browser history keep the current document during page changes", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "integration") {
    await page.route("**/api/v1/dashboard?*", async (route) => {
      const source = new URL(route.request().url()).searchParams.get("source");
      await route.fulfill({
        json: source === "measured" ? emptyDashboard("measured") : fixture,
      });
    });
  }

  const payloads: { path: string; status: number; type: string }[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.endsWith(".txt")) {
      payloads.push({
        path: pathname,
        status: response.status(),
        type: response.headers()["content-type"] || "",
      });
    }
  });

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "現在の計測値" }),
  ).toBeVisible();
  const documentOrigin = await page.evaluate(() => {
    Reflect.set(window, "yukimiruNavigationSentinel", "current-document");
    return performance.timeOrigin;
  });
  const documentRequests: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) documentRequests.push(request.url());
  });

  async function expectCurrentDocument() {
    expect(
      await page.evaluate(() => ({
        origin: performance.timeOrigin,
        sentinel: Reflect.get(window, "yukimiruNavigationSentinel"),
        navigations: performance.getEntriesByType("navigation").length,
      })),
    ).toEqual({
      origin: documentOrigin,
      sentinel: "current-document",
      navigations: 1,
    });
  }

  const navigation = page.getByRole("navigation", { name: "サイト内の移動" });
  await expect(page.getByRole("link", { name: "積雪深の設定" })).toHaveCount(0);
  await navigation.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "設定" }),
  ).toBeVisible();
  await expectCurrentDocument();

  await navigation.getByRole("link", { name: "履歴", exact: true }).click();
  await expect(page).toHaveURL(/\/history\/$/);
  await expectCurrentDocument();

  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expectCurrentDocument();
  await page.goForward();
  await expect(page).toHaveURL(/\/history\/$/);
  await expectCurrentDocument();

  await page.getByRole("link", { name: "ユキミル 概要" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "降雪・除雪の見通し" }),
  ).toBeVisible();
  await expectCurrentDocument();
  await navigation.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expect(
    page.getByRole("region", { name: "データの出典" }),
  ).toBeVisible();
  await expectCurrentDocument();

  expect(documentRequests).toEqual([]);
  for (const route of ["/settings/", "/history/"]) {
    expect(payloads.some(({ path }) => path.startsWith(route))).toBe(true);
  }
  for (const { path, status, type } of payloads) {
    expect(status, path).toBe(200);
    expect(type, path).toContain("text/plain");
  }
});
