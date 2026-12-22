import { expect, test } from "./test";
import { fixture } from "../fixtures";
import { weatherFixture } from "../weather-fixture";
import type { WebSocketRoute } from "@playwright/test";

const enabled =
  process.env.NEXT_PUBLIC_EDGE_API_URL === "http://127.0.0.1:3000";

test("dashboard receives an edge live update without origin signaling", async ({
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
  let socket: WebSocketRoute | undefined;
  let directRequests = 0;
  await page.route("**/api/v1/dashboard?*", (route) =>
    route.fulfill({ json: initial }),
  );
  await page.route("**/api/v1/weather", (route) =>
    route.fulfill({ json: weatherFixture }),
  );
  await page.route("**/api/v1/history?*", (route) =>
    route.fulfill({
      json: { latest: initial.latest, samples: [], next: null },
    }),
  );
  await page.route("**/api/v1/realtime/**", (route) => {
    directRequests++;
    return route.abort();
  });
  await page.route("**/api/v1/events?*", (route) => {
    directRequests++;
    return route.abort();
  });
  await page.routeWebSocket("**/api/v1/live?*", (ws) => {
    socket = ws;
    ws.onMessage((message) => {
      if (message === "ping") ws.send("pong");
    });
  });
  await page.goto("/");
  const temperature = page.locator(".feature-shelf dd").first();
  await expect(temperature).toContainText("18.4");
  await expect.poll(() => Boolean(socket)).toBe(true);
  socket?.send(
    JSON.stringify({
      ...initial,
      latest: {
        ...initial.latest,
        observed_at: now.toISOString(),
        readings: {
          ...fixture.latest!.readings,
          am2302: {
            status: "ok",
            values: { temperature_c: 19.1, humidity_percent: 80 },
          },
        },
      },
      history: [],
    }),
  );
  await expect(temperature).toContainText("19.1");
  expect(directRequests).toBe(0);
  await page.screenshot({
    path: testInfo.outputPath("edge-dashboard.png"),
    fullPage: true,
  });
});
