import { afterEach, expect, test, vi } from "vitest";
import worker from "../history/worker-entry.js";
import { fixture } from "../fixtures";

const key = "readings/v1/simulation/cm9vZi0wMQ/09221574225474775807.json";
const object = { key, size: 100 };
const list = async () => ({ objects: [object] });
const empty = async () => ({ objects: [] });
const fail = () => {
  throw new Error(`private R2 error: ${key}`);
};
const requestId = "1234567890abcdef";
const event = "history_request";

afterEach(() => vi.restoreAllMocks());

async function history(
  READINGS: unknown,
  query = "",
  method = "GET",
  ray: string | null = `${requestId}-NRT`,
) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const headers = new Headers({ Authorization: "Bearer private-token" });
  if (ray) headers.set("CF-Ray", ray);
  const response = await worker.fetch(
    new Request(`https://api.yukimiru.iy0306.com/api/v1/history${query}`, {
      headers,
      method,
    }),
    { READINGS },
  );
  return { response, log, error };
}

test.each([
  { stage: "config", reason: "missing_binding", bucket: undefined },
  { stage: "r2", reason: "list_failed", bucket: { list: fail } },
  {
    stage: "r2",
    reason: "get_failed",
    bucket: {
      list: async () => ({ objects: [object, object] }),
      get: async () => fail(),
    },
  },
  { stage: "r2", reason: "missing_object", bucket: { list, get: () => null } },
  {
    stage: "decode",
    reason: "invalid_json",
    bucket: { list, get: () => new Response("private, malformed body") },
  },
  {
    stage: "decode",
    reason: "body_read_failed",
    bucket: { list, get: () => ({ json: fail }) },
  },
  {
    stage: "validate",
    reason: "invalid_reading",
    bucket: {
      list,
      get: () => Response.json({ ...fixture.latest, device_id: "other" }),
    },
  },
  {
    stage: "validate",
    reason: "invalid_reading",
    bucket: { list, get: () => Response.json(null) },
  },
  {
    stage: "r2",
    reason: "list_failed",
    bucket: {
      list: vi.fn().mockImplementationOnce(empty).mockImplementation(fail),
    },
    query: "?start=2026-12-21",
  },
  {
    stage: "r2",
    reason: "list_failed",
    bucket: {
      list: vi
        .fn()
        .mockResolvedValueOnce({ objects: [object], truncated: true })
        .mockImplementation(fail),
    },
    query: "?revision=",
  },
  {
    stage: "internal",
    reason: "unexpected",
    bucket: { list: () => null },
  },
])(
  "logs $stage/$reason once without disclosing details (#%#)",
  async ({ stage, reason, bucket, query }) => {
    const { response, log, error } = await history(bucket, query);
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://yukimiru.iy0306.com",
    );
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.json()).toEqual({
      error: "Readings storage is unavailable",
    });
    expect(log).not.toHaveBeenCalled();
    expect(error.mock.calls).toStrictEqual([
      [{ event, requestId, status: 503, stage, reason }],
    ]);
  },
);

test.each([
  { list: empty, samples: [] },
  { list, samples: [fixture.latest] },
])(
  "counts successful pages without logging samples (#%#)",
  async ({ list, samples }) => {
    const { response, log, error } = await history({
      list,
      get: () => Response.json(fixture.latest),
    });
    expect(response.status).toBe(200);
    expect((await response.json()).samples).toEqual(samples);
    expect(error).not.toHaveBeenCalled();
    expect(log.mock.calls).toStrictEqual([
      [{ event, requestId, status: 200, stage: "response", reason: "ok" }],
    ]);
  },
);

test.each([
  ["GET", "?limit=0", 400, "invalid_input"],
  ["GET", "?before=invalid", 400, "invalid_input"],
  ["GET", "?source=invalid", 400, "invalid_input"],
  ["GET", "?start=2026-02-31", 400, "invalid_input"],
  ["GET", "?cursor=private-key", 400, "invalid_input"],
  ["GET", `?cursor=${key}&start=2026-12-22`, 400, "invalid_input"],
  ["POST", "", 405, "method_not_allowed"],
] as const)(
  "separates rejected %s requests from service failures (#%#)",
  async (method, query, status, reason) => {
    const { response, log, error } = await history(
      { list: fail },
      query,
      method,
    );
    expect(response.status).toBe(status);
    expect(error).not.toHaveBeenCalled();
    expect(log.mock.calls).toStrictEqual([
      [{ event, requestId, status, stage: "request", reason }],
    ]);
  },
);

test.each([null, "private-value"])(
  "uses a UUID when CF-Ray is absent or malformed (%s)",
  async (ray) => {
    const { error } = await history(undefined, "", "GET", ray);
    expect(error.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  },
);
