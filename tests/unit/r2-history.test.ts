import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchDashboard, fetchHistoryDashboard } from "../../lib/dashboard";
import worker from "../history/worker-entry.js";
import { fixture } from "../fixtures";

const prefix = "readings/v1/simulation/cm9vZi0wMQ/";
const sample = (observed_at: string) => ({ ...fixture.latest!, observed_at });
const key = (reading: ReturnType<typeof sample>) =>
  `${prefix}${((1n << 63n) - 1n - BigInt(Date.parse(reading.observed_at)) * 1000n).toString().padStart(20, "0")}.json`;

afterEach(() => vi.unstubAllGlobals());

describe("R2 history API", () => {
  test("only the overview opts out of history, including on a legacy API", async () => {
    const calls: (string | null)[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname === "/api/v1/history")
        return new Response(null, { status: 404 });
      const history = url.searchParams.get("history");
      calls.push(history);
      return Response.json(
        history === "0" ? { ...fixture, history: [] } : fixture,
      );
    });
    const signal = new AbortController().signal;
    const overview = await fetchDashboard("simulation", signal);
    expect(overview.latest).toEqual(fixture.latest);
    expect(overview.history).toEqual([]);
    const records = await fetchHistoryDashboard("simulation", signal, "", "");
    expect(records.history).toEqual(fixture.history);
    expect(calls).toEqual(["0", null]);
  });

  test("returns a direct, newest-first cursor page, limited by the JST observation period", async () => {
    const rows = [
      sample("2026-12-21T15:00:00Z"),
      sample("2026-12-21T14:59:59Z"),
      sample("2026-12-20T15:00:00Z"),
      sample("2026-12-20T14:59:59Z"),
    ];
    const objects = rows.map((row) => ({ key: key(row), size: 100 }));
    const list = vi.fn(
      async (options: {
        prefix: string;
        startAfter?: string;
        limit: number;
      }) => {
        const eligible = objects.filter(
          (object) =>
            object.key.startsWith(options.prefix) &&
            (!options.startAfter || object.key > options.startAfter),
        );
        const selected = eligible.slice(0, Math.min(options.limit, 1));
        return {
          objects: selected,
          truncated: selected.length < eligible.length,
        };
      },
    );
    const get = vi.fn(async (objectKey: string) => ({
      json: async () => rows.find((row) => key(row) === objectKey),
    }));
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const url = new URL(
      "https://api.yukimiru.iy0306.com/api/v1/history?source=simulation&start=2026-12-21&end=2026-12-21",
    );
    const env = { READINGS: { list, get } };
    const first = await worker.fetch(new Request(url), env);
    expect(first.status).toBe(200);
    const page = await first.json();
    expect(page.samples).toEqual([rows[1]]);
    expect(page.latest).toEqual(rows[0]);
    expect(page.next).toBe(key(rows[1]));
    url.searchParams.set("cursor", page.next);
    const next = await (await worker.fetch(new Request(url), env)).json();
    expect(next.samples).toEqual([rows[2]]);
    url.searchParams.set("cursor", next.next);
    const final = await (await worker.fetch(new Request(url), env)).json();
    expect(final.samples).toEqual([]);
    expect(final.next).toBeNull();
    expect(upstream).not.toHaveBeenCalled();
  });

  test("rejects an unrelated bucket cursor", async () => {
    const list = vi.fn();
    const response = await worker.fetch(
      new Request(
        "https://api.yukimiru.iy0306.com/api/v1/history?source=measured&cursor=readings/v1/simulation/other/123.json",
      ),
      { READINGS: { list } },
    );
    expect(response.status).toBe(400);
    expect(list).not.toHaveBeenCalled();
  });

  test.each([
    "other/path.json",
    "09221574225474775807.json,09221574225474775807.json",
    Array.from(
      { length: 101 },
      (_, index) => `${String(index).padStart(20, "0")}.json`,
    ).join(","),
  ])(
    "rejects invalid exact reading keys without accessing R2",
    async (keys) => {
      const url = new URL("https://api.yukimiru.iy0306.com/api/v1/history");
      url.searchParams.set("keys", keys);
      const get = vi.fn();
      const list = vi.fn();
      const response = await worker.fetch(new Request(url), {
        READINGS: { get, list },
      });
      expect(response.status).toBe(400);
      expect(get).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
    },
  );

  test("loads cursor pages and preserves the global latest observation for an historical period", async () => {
    const first = sample("2026-12-21T10:00:00Z");
    const second = sample("2026-12-21T09:00:00Z");
    const latest = sample("2026-12-22T12:00:00Z");
    const fetchMock = vi.fn(async (url: URL) => {
      expect(url.pathname).toBe("/api/v1/history");
      expect(url.searchParams.get("start")).toBe("2026-12-21");
      return Response.json(
        url.searchParams.has("cursor")
          ? { samples: [second], next: null, latest: null }
          : { samples: [first], next: "next-key", latest },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const data = await fetchHistoryDashboard(
      "simulation",
      new AbortController().signal,
      "2026-12-21",
      "2026-12-21",
    );
    expect(data.history).toEqual([second, first]);
    expect(data.latest).toEqual(latest);
    expect(data.history_limited).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
