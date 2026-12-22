import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { Agent, fetch as pooledFetch } from "undici";

// Reuse a bounded pool during HTTP bursts so the generator itself does not
// exhaust the host OS listening backlog. WebSockets use independent sockets.
const httpPool = new Agent({ connections: 24 });

const { values } = parseArgs({
  options: {
    viewers: { type: "string", default: "128" },
    parallel: { type: "string", default: "128" },
    fixture: { type: "string" },
    // Optional real isolated Go API for HTTP reads. Signaling remains a mock so
    // no external Cloudflare or production service is used by this test.
    origin: { type: "string" },
  },
});
const viewers = Number(values.viewers);
const parallel = Number(values.parallel);
if (
  !Number.isSafeInteger(viewers) ||
  viewers < 1 ||
  viewers > 10_000 ||
  !Number.isSafeInteger(parallel) ||
  parallel < 1
)
  throw new Error("Invalid benchmark size");
if (
  values.origin &&
  !["127.0.0.1", "localhost", "[::1]"].includes(new URL(values.origin).hostname)
)
  throw new Error("Test origin must be local");
const fixture = values.fixture
  ? JSON.parse(await readFile(values.fixture, "utf8")).readings
  : {
      am2302: {
        status: "ok",
        values: { temperature_c: 18.4, humidity_percent: 70.2 },
      },
    };
const selection = "device_id=roof-01&source=measured";
const dashboard = `/api/v1/dashboard?${selection}&history=0`;
const weather = "/api/v1/weather";
const history = `/api/v1/history/view?${selection}&metric=am2302:temperature_c`;
let observation = new Date().toISOString();
let observationOverride;
let counts = {};
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  counts[url.pathname] = (counts[url.pathname] || 0) + 1;
  const reply = (data, status = 200) => {
    response.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(data));
  };
  if (url.pathname.startsWith("/api/v1/realtime/")) {
    request.resume();
    return reply({
      token: "emulated",
      sessionDescription: { type: "offer", sdp: "emulated" },
      channelId: 1,
      ok: true,
    });
  }
  if (values.origin) {
    try {
      const result = await fetch(
        new URL(url.pathname + url.search, values.origin),
      );
      const body = await result.json();
      if (observationOverride && url.pathname === "/api/v1/dashboard") {
        body.latest = { ...body.latest, observed_at: observationOverride };
        body.server_time = observationOverride;
      }
      return reply(body, result.status);
    } catch {
      return reply({ error: "local origin failed" }, 502);
    }
  }
  if (url.pathname === "/api/v1/dashboard")
    return reply({
      device_id: "roof-01",
      source: "measured",
      latest: {
        device_id: "roof-01",
        source: "measured",
        observed_at: observation,
        readings: fixture,
      },
      history: [],
      stale: false,
      server_time: new Date().toISOString(),
    });
  if (url.pathname === weather) return reply({ status: "fresh", days: [] });
  if (url.pathname === "/api/v1/history/view")
    return reply({ revision: "1", records: [], buckets: [] });
  return reply({ error: "Not found" }, 404);
});
server.listen(0, "127.0.0.1", 4096);
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    workers: [
      {
        name: "yukimiru-edge-test",
        modules: await Promise.all(
          ["main", "index", "edge-routes", "edge-protocol", "edge-objects"].map(
            async (name) => ({
              type: "ESModule",
              path: `worker/${name}.js`,
              contents: await readFile(`worker/${name}.js`, "utf8"),
            }),
          ),
        ),
        compatibilityDate: "2026-12-21",
        bindings: { ORIGIN_API_URL: origin, EDGE_DEVICE_ID: "roof-01" },
        outboundService: (request) =>
          fetch(request.url, { redirect: "manual" }),
        durableObjects: {
          READ_RELAYS: { className: "ReadRelay", useSQLite: true },
          LIVE_SHARDS: { className: "LiveShard", useSQLite: true },
          LIVE_COORDINATORS: { className: "LiveCoordinator", useSQLite: true },
        },
      },
    ],
  }),
);
const sockets = [];
let updateCount = 0;
let expected;
let resolveDelivery;
const allDelivered = new Promise((resolve) => {
  resolveDelivery = resolve;
});

async function parallelViewers(operation) {
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(viewers, parallel) }, async () => {
      for (;;) {
        const i = index++;
        if (i >= viewers) return;
        await operation(i);
      }
    }),
  );
}

async function get(base, path, options) {
  const response = await pooledFetch(new URL(path, base), {
    signal: AbortSignal.timeout(45_000),
    dispatcher: httpPool,
    ...options,
  });
  const body = await response.text();
  if (response.status !== 200)
    throw new Error(
      `${path} returned ${response.status}: ${body.slice(0, 100)}`,
    );
  return JSON.parse(body);
}

function connect(base) {
  const url = new URL(`/api/v1/live?${selection}`, base);
  url.protocol = "ws:";
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    sockets.push(socket);
    let received = false;
    const timeout = setTimeout(
      () => reject(new Error("WebSocket open timed out")),
      30_000,
    );
    socket.addEventListener(
      "open",
      () => {
        clearTimeout(timeout);
        resolve();
      },
      { once: true },
    );
    socket.addEventListener(
      "error",
      () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket upgrade failed"));
      },
      { once: true },
    );
    socket.addEventListener("message", ({ data }) => {
      if (received || !expected || typeof data !== "string" || data === "pong")
        return;
      try {
        if (JSON.parse(data).latest?.observed_at === expected) {
          received = true;
          if (++updateCount === viewers) resolveDelivery();
        }
      } catch {
        /* Ignore non-data frames. */
      }
    });
  });
}

try {
  const edge = (await mf.ready).href;
  console.error(`Origin ${origin}; Worker ${edge}`);
  const start = performance.now();
  await parallelViewers(async (i) => {
    const reads = [get(origin, dashboard), get(origin, weather)];
    if (i % 5 === 0) reads.push(get(origin, history));
    const signal = async () => {
      for (const operation of ["session", "answer", "channel"])
        await get(origin, `/api/v1/realtime/${operation}`, {
          method: "POST",
          body: "{}",
        });
    };
    await Promise.all([...reads, signal()]);
  });
  const before = {
    originRequests: { ...counts },
    elapsedMs: Math.round(performance.now() - start),
  };
  console.error("Baseline completed");
  counts = {};
  const edgeStart = performance.now();
  await parallelViewers(async (i) => {
    const reads = [get(edge, dashboard), get(edge, weather), connect(edge)];
    if (i % 5 === 0) reads.push(get(edge, history));
    await Promise.all(reads);
  });
  if (
    sockets.filter((socket) => socket.readyState === WebSocket.OPEN).length !==
    viewers
  )
    throw new Error("Not all viewer connections are open");
  const openedMs = Math.round(performance.now() - edgeStart);
  // Check the fan-out from the real Durable Objects runtime, not a mock of it.
  expected = new Date().toISOString();
  observation = expected;
  observationOverride = expected;
  const updateStart = performance.now();
  const timeout = setTimeout(() => resolveDelivery(), 25_000);
  await allDelivered;
  clearTimeout(timeout);
  if (updateCount !== viewers)
    throw new Error(
      `Only ${updateCount}/${viewers} viewers received the observation`,
    );
  const after = {
    originRequests: { ...counts },
    openedMs,
    updateMs: Math.round(performance.now() - updateStart),
    openViewers: viewers,
    delivered: updateCount,
  };
  const total = (entries) =>
    Object.values(entries).reduce((sum, n) => sum + n, 0);
  console.log(
    JSON.stringify(
      {
        viewers,
        parallel,
        before,
        after,
        originReductionPercent:
          Math.round(
            10000 *
              (1 - total(after.originRequests) / total(before.originRequests)),
          ) / 100,
      },
      null,
      2,
    ),
  );
  if (
    after.originRequests["/api/v1/realtime/session"] ||
    after.originRequests["/api/v1/realtime/channel"] ||
    after.originRequests["/api/v1/realtime/answer"]
  )
    throw new Error("Edge viewers unexpectedly used origin signaling");
  if (total(after.originRequests) >= total(before.originRequests))
    throw new Error("Origin requests did not decrease");
} finally {
  for (const socket of sockets) socket.close();
  await mf.dispose();
  await httpPool.destroy();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
