import { afterEach, expect, test, vi } from "vitest";
import {
  cacheTTL,
  dashboardKey,
  errorPacket,
  fetchPublic,
  liveSelection,
  packetResponse,
  readKey,
} from "../../worker/edge-protocol.js";
import { edgeRoute } from "../../worker/edge-routes.js";

const origin = "https://yukimiru.example";
const env = {
  ORIGIN_API_URL: "https://api.example",
  EDGE_DEVICE_ID: "roof-01",
};
afterEach(() => vi.unstubAllGlobals());

test("public reads use canonical keys and fixed time-to-live", () => {
  const url = new URL(
    "/api/v1/dashboard?source=measured&device_id=roof-01&history=0",
    origin,
  );
  expect(readKey(url)).toBe(
    dashboardKey({ device: "roof-01", source: "measured" }),
  );
  expect(cacheTTL(readKey(url))).toBe(2000);
  expect(readKey(new URL("/api/v1/realtime/session", origin))).toBeNull();
  expect(liveSelection(url, env)).toEqual({
    device: "roof-01",
    source: "measured",
  });
  expect(liveSelection(new URL("/?device_id=other", origin), env)).toBeNull();
});

test("origin fetch is public, rejects redirects, and returns a bounded cache packet", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ ok: true }, { headers: { "Set-Cookie": "private=1" } }),
  );
  vi.stubGlobal("fetch", fetcher);
  const key = "/api/v1/weather";
  const packet = await fetchPublic(env, key);
  expect(packet.status).toBe(200);
  expect(packet.expiresAt).toBeGreaterThan(Date.now());
  expect(packetResponse(packet).headers.get("Cache-Control")).toBe("no-store");
  expect(packetResponse(packet, 2).headers.get("Cache-Control")).toBe(
    "public, max-age=2",
  );
  expect(packetResponse(packet).headers.get("Set-Cookie")).toBeNull();
  expect(fetcher).toHaveBeenCalledWith(
    new URL(key, env.ORIGIN_API_URL),
    expect.objectContaining({
      redirect: "manual",
      headers: { Accept: "application/json" },
    }),
  );
  fetcher.mockResolvedValueOnce(new Response(null, { status: 302 }));
  expect((await fetchPublic(env, key)).status).toBe(502);
  fetcher.mockRejectedValueOnce(new Error("offline"));
  expect((await fetchPublic(env, key)).status).toBe(502);
});

test("read routes cannot write and retry a busy relay", async () => {
  const request = new Request(`${origin}/api/v1/weather`);
  const read = vi
    .fn()
    .mockResolvedValueOnce(errorPacket(429, "busy", 2))
    .mockResolvedValueOnce({
      ...errorPacket(200, "ok"),
      expiresAt: Date.now() + 3000,
    });
  const getByName = vi.fn(() => ({ read }));
  const cache = {
    match: vi.fn(async () => undefined),
    put: vi.fn(async () => {}),
  };
  vi.stubGlobal("caches", { default: cache });
  const ctx = { waitUntil: vi.fn() };
  const result = await edgeRoute(request, { READ_RELAYS: { getByName } }, ctx);
  expect(result.status).toBe(200);
  expect(read).toHaveBeenCalledTimes(2);
  expect(getByName.mock.calls[0]).not.toEqual(getByName.mock.calls[1]);
  expect(cache.put).toHaveBeenCalledTimes(1);
  expect(
    (await edgeRoute(new Request(request.url, { method: "POST" }), env)).status,
  ).toBe(405);
  expect(
    await edgeRoute(new Request(`${origin}/api/v1/realtime/session`), env),
  ).toBeUndefined();
});

test("live route validates the device and origin and retries full shards", async () => {
  const url = `${origin}/api/v1/live?device_id=roof-01&source=measured`;
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(new Response("connected"));
  const getByName = vi.fn(() => ({ fetch }));
  const bindings = { ...env, LIVE_SHARDS: { getByName } };
  expect((await edgeRoute(new Request(url), bindings)).status).toBe(426);
  const headers = { Upgrade: "websocket", Origin: origin };
  expect(
    (
      await edgeRoute(
        new Request(url, {
          headers: { ...headers, Origin: "https://other.example" },
        }),
        bindings,
      )
    ).status,
  ).toBe(400);
  expect(
    (await edgeRoute(new Request(url, { headers }), bindings)).status,
  ).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(2);
});
