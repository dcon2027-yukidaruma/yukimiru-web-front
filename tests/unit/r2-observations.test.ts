import { afterEach, expect, test, vi } from "vitest";
import worker from "../history/worker-entry.js";
import observations from "../r2-observations.json";

// Same vectors as yukimiru-web-sv/internal/cloudflare/testdata/r2-observations.json.
const [tomorrow, , , firstMicrosecond, midnight, yesterday] = observations;
const period = "start=2026-12-21&end=2026-12-21";

function history(entries: { key: string; sample: unknown }[]) {
  const cache = {
    match: vi.fn(async (): Promise<Response | undefined> => undefined),
    put: vi.fn(async () => {}),
  };
  vi.stubGlobal("caches", { default: cache });
  const bucket = {
    async list({
      startAfter = "",
      limit,
    }: {
      startAfter?: string;
      limit: number;
    }) {
      const objects = entries
        .filter(({ key }) => key > startAfter)
        .map(({ key }) => ({ key, size: 100, etag: key }));
      return {
        objects: objects.slice(0, limit),
        truncated: objects.length > limit,
      };
    },
    get: vi.fn(async (key: string) =>
      Response.json(entries.find((entry) => entry.key === key)!.sample),
    ),
  };
  const fetch = (query = "") =>
    worker.fetch(
      new Request("https://api.yukimiru.iy0306.com/api/v1/history?" + query),
      { READINGS: bucket },
    );
  return { fetch, cache, bucket };
}

afterEach(() => vi.unstubAllGlobals());

test("matches Go UnixMicro keys and includes both edges of the JST day", async () => {
  const { fetch, cache } = history(observations);
  const rows = observations.map(({ sample }) => sample);
  const all = await fetch();
  expect((await all.json()).samples).toEqual(rows);
  expect(cache.put).toHaveBeenCalledTimes(rows.length);
  const page = await fetch(period);
  expect(await page.json()).toMatchObject({
    samples: rows.slice(1, -1),
    latest: tomorrow.sample,
    next: null,
  });
});

test.each([
  ["previous day", midnight.key, yesterday.sample, period],
  ["global latest outside the period", tomorrow.key, midnight.sample, period],
  [
    "cursor page",
    midnight.key,
    firstMicrosecond.sample,
    period + "&cursor=" + firstMicrosecond.key,
  ],
] as const)(
  "rejects a time mismatch on the %s without caching the body",
  async (_, key, sample, query) => {
    const { fetch, cache, bucket } = history([{ key, sample }]);
    const response = await fetch(query);
    expect(bucket.get).toHaveBeenCalledWith(key);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Readings storage is unavailable",
    });
    expect(cache.put).not.toHaveBeenCalled();
  },
);

test("accepts a matching cached body without accessing R2 again", async () => {
  const { fetch, cache, bucket } = history([firstMicrosecond]);
  cache.match.mockResolvedValueOnce(Response.json(firstMicrosecond.sample));
  expect(await (await fetch()).json()).toMatchObject({
    samples: [firstMicrosecond.sample],
    latest: firstMicrosecond.sample,
  });
  expect(bucket.get).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});

test("rechecks a cached body even when only the last microsecond differs", async () => {
  const { fetch, cache, bucket } = history([midnight]);
  cache.match.mockResolvedValueOnce(Response.json(firstMicrosecond.sample));
  expect((await fetch()).status).toBe(503);
  expect(bucket.get).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});

test.each([
  { observed_at: [midnight.sample.observed_at] },
  { observed_at: "2026-12-20T24:00:00+09:00" },
  { observed_at: "2026-12-20T15:00:00" },
  { observed_at: "2026-12-20 15:00:00Z" },
])("rejects a malformed timestamp $observed_at", async (invalid) => {
  const { fetch, cache } = history([
    { key: midnight.key, sample: { ...midnight.sample, ...invalid } },
  ]);
  expect((await fetch()).status).toBe(503);
  expect(cache.put).not.toHaveBeenCalled();
});
