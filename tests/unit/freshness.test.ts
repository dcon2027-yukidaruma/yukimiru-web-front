import { afterEach, expect, test, vi } from "vitest";
import {
  fetchDashboard,
  fetchHistoryDashboard,
  mergeLiveReading,
  parseDashboard,
  type Dashboard,
} from "../../lib/dashboard";
import { calibrationTimestamp } from "../../lib/freshness";
import {
  calculateSnowDepth,
  type SnowDepthCalibration,
} from "../../lib/snow-depth";
import worker from "../history/worker-entry.js";
import { fixture } from "../fixtures";

const calibration: SnowDepthCalibration = {
  deviceId: fixture.device_id,
  source: fixture.source,
  referenceDistanceCm: 42,
  direction: "vertical_down",
  calibratedAt: "2026-12-21T03:45:00.000Z",
};

const latest = { ...fixture.latest!, observed_at: "2026-12-21T03:51:00.000Z" };
const reading = (
  server_time: string,
  observed_at = latest.observed_at,
  stale = false,
) =>
  parseDashboard(
    { ...fixture, latest: { ...latest, observed_at }, server_time, stale },
    fixture.device_id,
    fixture.source,
  );

function expectFreshness(data: Dashboard, stale: boolean) {
  expect(data.stale).toBe(stale);
  expect(calculateSnowDepth(data, calibration, false).status).toBe(
    stale ? "stale" : "available",
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test.each([
  ["2026-12-21T04:02:00Z", "2026-12-21T03:52:00.000Z", false],
  ["2026-12-21T03:30:00Z", "2026-12-21T03:52:00.000Z", false],
  ["2026-12-21T04:12:00Z", "2026-12-21T04:01:00.000Z", false],
  ["2026-12-21T03:30:00Z", "2026-12-21T04:01:00.001Z", true],
])(
  "dashboard, roof and history agree with client %s and server %s",
  async (client, server_time, stale) => {
    vi.setSystemTime(new Date(server_time));
    const key =
      "readings/v1/simulation/cm9vZi0wMQ/" +
      ((1n << 63n) - 1n - BigInt(Date.parse(latest.observed_at)) * 1000n)
        .toString()
        .padStart(20, "0") +
      ".json";
    const history = await worker.fetch(
      new Request(
        "https://api.yukimiru.iy0306.com/api/v1/history?source=simulation",
      ),
      {
        READINGS: {
          list: async () => ({
            objects: [{ key, size: 100 }],
            truncated: false,
          }),
          get: async () => Response.json(latest),
        },
      },
    );
    expect(history.headers.get("Access-Control-Expose-Headers")).toContain(
      "X-Server-Time",
    );
    expect(history.headers.get("X-Server-Time")).toBe(server_time);

    vi.setSystemTime(new Date(client));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        url.pathname === "/api/v1/history"
          ? history
          : Response.json({ ...fixture, latest, server_time, stale }),
      ),
    );
    const { signal } = new AbortController();
    const dashboard = await fetchDashboard(fixture.source, signal);
    const records = await fetchHistoryDashboard(fixture.source, signal, "", "");
    expectFreshness(dashboard, stale);
    expect(records.latest).toEqual(latest);
    expect(records.stale).toBe(stale);
  },
);

test("realtime advances freshness even when a delayed observation cannot replace latest", () => {
  vi.setSystemTime(new Date("2026-12-21T02:00:00Z"));
  const start = reading("2026-12-21T03:52:00.000Z");
  const delayed = "2026-12-21T03:49:00.000Z";
  const boundary = mergeLiveReading(
    start,
    reading("2026-12-21T04:01:00.000Z", delayed, true),
  );
  expectFreshness(boundary, false);
  const expired = mergeLiveReading(
    boundary,
    reading("2026-12-21T04:01:00.001Z", delayed, true),
  );
  expect(expired.latest).toEqual(latest);
  expectFreshness(expired, true);
  expectFreshness(mergeLiveReading(expired, start), true);
  vi.setSystemTime(new Date("2026-12-21T06:00:00Z"));
  const fresh = mergeLiveReading(
    expired,
    reading("2026-12-21T04:02:00Z", "2026-12-21T04:01:30Z"),
  );
  expectFreshness(fresh, false);
  expect(calculateSnowDepth(fresh, calibration, true).status).toBe("stale");
  expect(
    calculateSnowDepth(
      fresh,
      { ...calibration, calibratedAt: "2026-12-21T04:01:45.000Z" },
      false,
    ).status,
  ).toBe("awaiting_reading");
});

test("legacy dashboards honor the API flag and an unknown history clock cannot certify freshness", async () => {
  vi.setSystemTime(new Date("2026-12-21T00:00:00Z"));
  for (const stale of [false, true]) {
    expectFreshness(
      parseDashboard(
        { ...fixture, latest, stale },
        fixture.device_id,
        fixture.source,
      ),
      stale,
    );
  }
  expect(() => reading("invalid")).toThrow("データ形式");
  const page = { samples: [latest], latest, next: null };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(
        Response.json(page, { headers: { "X-Server-Time": "invalid" } }),
      )
      .mockResolvedValueOnce(
        Response.json(page, {
          headers: { Date: "Mon, 21 Dec 2026 03:52:00 GMT" },
        }),
      ),
  );
  const load = () =>
    fetchHistoryDashboard(fixture.source, new AbortController().signal, "", "");
  expect((await load()).stale).toBe(true);
  expect((await load()).stale).toBe(true);
  expect((await load()).stale).toBe(false);
});

test("a calibration uses elapsed time on the server clock across device clock changes", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T00:00:00Z"));
  reading("2026-12-22T03:52:00Z");
  vi.advanceTimersByTime(3_000);
  reading("2026-12-22T03:52:01Z");
  vi.setSystemTime(new Date("2026-12-20T00:00:00Z"));
  expect(calibrationTimestamp()).toBe("2026-12-22T03:52:03.000Z");
});
