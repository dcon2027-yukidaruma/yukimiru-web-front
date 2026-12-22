import { expect, test } from "./test";
import { fixture } from "../fixtures";
import { weatherFixture } from "../weather-fixture";

const enabled = process.env.NEXT_PUBLIC_DIRECT_LIVE === "1";

test("dashboard receives snapshot SSE directly with no SFU signaling", async ({
  page,
}, testInfo) => {
  test.skip(!enabled || testInfo.project.name !== "integration");
  const now = new Date();
  const initial = {
    ...fixture,
    source: "measured",
    latest: {
      ...fixture.latest!,
      source: "measured",
      observed_at: new Date(now.getTime() - 1000).toISOString(),
      readings: {
        ...fixture.latest!.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 18.4, humidity_percent: 70 },
        },
      },
    },
    history: [],
    server_time: now.toISOString(),
  };
  let signaling = 0;
  await page.route("**/api/v1/dashboard?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("cache")).toBe("1");
    return route.fulfill({
      json: initial,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({
      json: weatherFixture,
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.route("**/api/v1/realtime/**", (route) => {
    signaling++;
    return route.abort();
  });
  await page.addInitScript(() => {
    class MockSource {
      onopen?: () => void;
      onmessage?: (event: MessageEvent) => void;
      constructor(url: URL) {
        document.documentElement.dataset.liveSource = url.toString();
        queueMicrotask(() => this.onopen?.());
        window.addEventListener("snapshot-fixture", (event) =>
          this.onmessage?.(
            new MessageEvent("message", {
              data: (event as CustomEvent).detail,
            }),
          ),
        );
      }
      close() {}
    }
    Object.defineProperty(window, "EventSource", { value: MockSource });
  });
  await page.goto("/");
  const temperature = page.locator(".feature-shelf dd").first();
  await expect(temperature).toContainText("18.4");
  await expect(page.locator("html")).toHaveAttribute(
    "data-live-source",
    /format=snapshot/,
    { timeout: 10000 },
  );
  const next = {
    ...initial,
    latest: {
      ...initial.latest,
      observed_at: now.toISOString(),
      readings: {
        ...initial.latest.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 19.1, humidity_percent: 80 },
        },
      },
    },
  };
  await page.evaluate(
    (snapshot) =>
      window.dispatchEvent(
        new CustomEvent("snapshot-fixture", {
          detail: JSON.stringify(snapshot),
        }),
      ),
    next,
  );
  await expect(temperature).toContainText("19.1");
  expect(signaling).toBe(0);
  await page.screenshot({
    path: testInfo.outputPath("direct-dashboard.png"),
    fullPage: true,
  });
});
