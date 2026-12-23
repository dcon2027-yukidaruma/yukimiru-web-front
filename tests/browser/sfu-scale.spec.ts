import { expect, test } from "./test";
import { fixture } from "../fixtures";
import { weatherFixture } from "../weather-fixture";

const enabled =
  process.env.NEXT_PUBLIC_SFU_SCALE === "1" ||
  process.env.NEXT_PUBLIC_SFU_TEST_OVERRIDE === "1";
const source =
  process.env.NEXT_PUBLIC_ENVIRONMENT === "production"
    ? "measured"
    : "simulation";

test("production scale mode displays a compact Realtime SFU frame and reuses the connection", async ({
  page,
}, testInfo) => {
  test.skip(!enabled);
  const now = new Date();
  const version = "06fca4400a1b3d45";
  let initial = {
    ...fixture,
    source,
    candidate_revision: version,
    history: [],
    server_time: now.toISOString(),
    latest: {
      ...fixture.latest!,
      source,
      observed_at: new Date(now.getTime() - 1000).toISOString(),
      readings: {
        ...fixture.latest!.readings,
        am2302: {
          status: "ok",
          values: { temperature_c: 18.4, humidity_percent: 70 },
        },
      },
    },
  };
  let dashboardReads = 0,
    sessions = 0;
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  await page.route("**/api/v1/dashboard?*", (route) => {
    dashboardReads++;
    expect(new URL(route.request().url()).searchParams.get("cache")).toBe("1");
    return route.fulfill({ headers, json: initial });
  });
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ headers, json: weatherFixture }),
  );
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      headers,
      json: { latest: initial.latest, samples: [initial.latest], next: null },
    }),
  );
  await page.route("**/api/v1/realtime/**", (route) => {
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/session")) {
      sessions++;
      expect(url.searchParams.get("protocol")).toBe("2");
      return route.fulfill({
        headers,
        json: {
          token: "emulated",
          sessionDescription: { type: "offer", sdp: "mock" },
        },
      });
    }
    if (url.pathname.endsWith("/channel"))
      return route.fulfill({
        headers,
        json: { channelId: 4, channelName: `readings-v2-${source}` },
      });
    return route.fulfill({ headers, json: { ok: true } });
  });
  await page.route("**/api/v1/history/view?*", (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("cache")).toBe("1");
    return route.fulfill({
      headers,
      json: {
        revision: "1",
        server_time: now.toISOString(),
        latest_at: initial.latest.observed_at,
        anchor: null,
        page: 0,
        step: 60,
        reset: true,
        records: [],
        buckets: [],
      },
    });
  });
  await page.addInitScript(() => {
    (window as Window & { __yukimiruSfuScale?: boolean }).__yukimiruSfuScale =
      true;
    Math.random = () => 0;
    class MockChannel extends EventTarget {
      readyState = "open";
      send() {
        document.documentElement.dataset.sfuReady = "true";
      }
    }
    class MockPeer extends EventTarget {
      connectionState = "connected";
      iceGatheringState = "complete";
      localDescription = { type: "answer", sdp: "mock" };
      async setRemoteDescription() {}
      async createAnswer() {
        return this.localDescription;
      }
      async setLocalDescription() {}
      createDataChannel(name: string) {
        const channel = new MockChannel();
        document.documentElement.dataset.sfuChannel = name;
        window.addEventListener("fixture-sfu-frame", (event) =>
          channel.dispatchEvent(
            new MessageEvent("message", {
              data: (event as CustomEvent).detail,
            }),
          ),
        );
        window.addEventListener("fixture-sfu-disconnect", () =>
          channel.dispatchEvent(new Event("close")),
        );
        return channel;
      }
      close() {}
    }
    Object.defineProperty(window, "RTCPeerConnection", { value: MockPeer });
  });
  await page.goto("/");
  const temperature = page.locator(".feature-shelf dd").first();
  await expect(temperature).toContainText("18.4");
  await expect(page.locator("html")).toHaveAttribute(
    "data-sfu-channel",
    `readings-v2-${source}`,
  );
  await expect(page.locator("html")).toHaveAttribute("data-sfu-ready", "true");
  await expect.poll(() => dashboardReads).toBeGreaterThanOrEqual(1);
  // Wait for the readiness reconciliation before sending the next observation.
  await expect.poll(() => dashboardReads).toBeGreaterThanOrEqual(2);
  const count = dashboardReads;
  const latest = {
    ...initial.latest,
    observed_at: now.toISOString(),
    readings: {
      ...initial.latest.readings,
      am2302: {
        status: "ok",
        values: { temperature_c: 19.1, humidity_percent: 80 },
      },
    },
  };
  const frame = {
    type: "snapshot",
    device_id: initial.device_id,
    source: initial.source,
    latest,
    server_time: now.toISOString(),
    stale: false,
    sensor_states: initial.sensor_states,
    candidate_revision: version,
  };
  await page.evaluate(
    (data) =>
      window.dispatchEvent(
        new CustomEvent("fixture-sfu-frame", { detail: JSON.stringify(data) }),
      ),
    frame,
  );
  await expect(temperature).toContainText("19.1");
  expect(dashboardReads).toBe(count);
  await page.screenshot({
    path: testInfo.outputPath("sfu-dashboard.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "履歴", exact: true }).click();
  await expect(page).toHaveURL(/\/history\//);
  await page.getByRole("link", { name: "概要", exact: true }).click();
  await expect(temperature).toBeVisible();
  expect(sessions).toBe(1);
  // A heartbeat advertising a missing observation initiates one recovery read.
  const recovered = {
    ...latest,
    observed_at: new Date(now.getTime() + 1000).toISOString(),
    readings: {
      ...latest.readings,
      am2302: {
        status: "ok",
        values: { temperature_c: 20.2, humidity_percent: 80 },
      },
    },
  };
  initial = {
    ...initial,
    latest: recovered,
    server_time: new Date(now.getTime() + 1000).toISOString(),
  };
  await page.evaluate(
    (data) =>
      window.dispatchEvent(
        new CustomEvent("fixture-sfu-frame", { detail: JSON.stringify(data) }),
      ),
    {
      type: "heartbeat",
      observed_at: recovered.observed_at,
      server_time: initial.server_time,
    },
  );
  await expect(temperature).toContainText("20.2");
  await page.evaluate(() =>
    window.dispatchEvent(new Event("fixture-sfu-disconnect")),
  );
  await expect(temperature).toContainText("20.2");
});
