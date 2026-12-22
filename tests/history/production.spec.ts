import { expect, test } from "@playwright/test";
import { emptyDashboard } from "../fixtures";
import { seedReadings, worker } from "./worker";
import { historySyncRevision } from "../../worker/history-revision.js";
import { verifyDeployment } from "../../scripts/verify-deployment.mjs";

const history = "**/api/v1/history?*";
let origin: URL;

// biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructured fixture parameters.
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(180_000); // Allow a cold Go module/build cache.
  ({ url: origin } = await worker.listen());
  await seedReadings(testInfo.outputPath());
});

test.afterAll(() => worker.close());

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("yukimiru-first-visit-tour-v1", "1"),
  );
});

test("Workers serves the built site directly with the expected asset headers", async () => {
  await verifyDeployment({ origin: origin.href, attempts: 1 });
  const index = await fetch(new URL("/", origin));
  const etag = index.headers.get("etag");
  expect(etag).toBeTruthy();
  const cached = await fetch(new URL("/", origin), {
    headers: { "If-None-Match": etag! },
  });
  expect(cached.status).toBe(304);
});

test("history sync and exact readings use the same R2 object versions", async ({
  request,
}) => {
  const url = new URL("/api/v1/history?source=measured", origin);
  const first = await request.get(url.href);
  expect(first.ok()).toBe(true);
  const snapshot = await first.json();
  expect(snapshot.entries).toHaveLength(2);
  expect(snapshot.entries[0][1]).toBeTruthy();

  const sync = new URL(url);
  sync.searchParams.set("sync", "1");
  sync.searchParams.set(
    "revision",
    await historySyncRevision(snapshot.entries, false),
  );
  expect(await (await request.get(sync.href)).json()).toMatchObject({
    sync: true,
    unchanged: true,
  });
  sync.searchParams.set("revision", "");
  expect(await (await request.get(sync.href)).json()).toMatchObject({
    sync: true,
    entries: snapshot.entries,
  });

  const exact = new URL(url);
  exact.searchParams.set("keys", snapshot.entries[0][0]);
  expect(await (await request.get(exact.href)).json()).toEqual({
    entries: [snapshot.entries[0]],
    samples: [snapshot.samples[0]],
  });
});

test("production history reads Go's R2 objects through the Worker across JST midnight", async ({
  page,
}) => {
  // Only redirect the request to the local Worker. Keep its path, query,
  // method, status and response body intact.
  await page.route(history, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await route.fetch({
      url: new URL(pathname + search, origin).href,
    });
    await route.fulfill({ response });
  });
  const first = page.waitForResponse(history);
  await page.goto("/history/");
  expect((await first).status()).toBe(200);
  await expect(
    page.getByRole("tab", { name: "実測", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("00:00:00");
  await expect(rows.nth(1).getByRole("cell", { name: "-2.5" })).toBeVisible();
  await expect(rows.nth(2)).toContainText("23:59:59");
  await expect(rows.nth(2).getByRole("cell", { name: "3.7" })).toBeVisible();

  await page.getByRole("button", { name: "終了日 指定なし" }).click();
  const filtered = page.waitForResponse(
    (response) =>
      new URL(response.url()).searchParams.get("end") === "2026-12-20",
  );
  await page.getByRole("button", { name: "2026年12月20日日曜日" }).click();
  expect(await (await filtered).json()).toMatchObject({
    samples: [{ observed_at: "2026-12-20T14:59:59.999999Z" }],
    latest: { observed_at: "2026-12-20T15:00:00Z" },
  });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("3.7");
});

test("a missing history route fails in production even with a healthy dashboard", async ({
  page,
}) => {
  let dashboardRequests = 0;
  await page.route("**/api/v1/dashboard?*", (route) => {
    dashboardRequests++;
    return route.fulfill({ json: emptyDashboard("measured") });
  });
  await page.route(history, (route) => route.fulfill({ status: 404 }));
  await page.goto("/history/");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "データを取得できませんでした。" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  expect(dashboardRequests).toBe(0);
});
