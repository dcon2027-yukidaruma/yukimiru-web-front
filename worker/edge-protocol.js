// Public read routes only. Ingestion, origin signaling and credentials never
// pass through these bindings.
const readTTL = new Map([
  ["/api/v1/dashboard", 2_000],
  ["/api/v1/weather", 30_000],
  ["/api/v1/history/view", 5_000],
  ["/api/v1/history", 3_000],
]);
export const SHARDS = 32;
export const SHARD_CAPACITY = 512;
export const POLL_INTERVAL = 5_000;
export const LEASE_INTERVAL = 60_000;
export const LEASE_DURATION = 150_000;
export const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export function readKey(url) {
  if (!readTTL.has(url.pathname) || url.search.length > 8192) return null;
  const key = new URL(url);
  key.searchParams.sort();
  return key.pathname + key.search;
}

export function cacheTTL(key) {
  return readTTL.get(key.split("?")[0]) ?? 0;
}

export function liveSelection(url, env) {
  const device = url.searchParams.get("device_id") || "roof-01";
  const source = url.searchParams.get("source") || "simulation";
  if (
    device !== (env.EDGE_DEVICE_ID || "roof-01") ||
    !/^[a-zA-Z0-9._-]{1,64}$/.test(device) ||
    !["measured", "simulation"].includes(source)
  )
    return null;
  return { device, source };
}

export function liveKey({ device, source }) {
  return `${device}:${source}`;
}

export function dashboardKey({ device, source }) {
  return `/api/v1/dashboard?${new URLSearchParams({ device_id: device, history: "0", source })}`;
}

export function randomShard() {
  return crypto.getRandomValues(new Uint32Array(1))[0] % SHARDS;
}

export function errorPacket(status, message, retryAfter) {
  return {
    status,
    body: JSON.stringify({ error: message }),
    headers: {
      "Content-Type": "application/json",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
    expiresAt: 0,
  };
}

export function packetResponse(packet, cacheSeconds = 0) {
  const headers = new Headers(packet.headers);
  headers.set(
    "Cache-Control",
    cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : "no-store",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(
    [204, 205, 304].includes(packet.status) ? null : packet.body,
    { status: packet.status, headers },
  );
}

async function boundedText(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = "";
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return result + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES)
        throw new Error("Origin response too large");
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function fetchPublic(env, key) {
  if (!cacheTTL(key)) return errorPacket(400, "Invalid read route");
  try {
    const upstream = await fetch(new URL(key, env.ORIGIN_API_URL), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: "application/json" },
    });
    if (upstream.status >= 300 && upstream.status < 400)
      return errorPacket(502, "Unexpected origin redirect");
    const headers = {};
    for (const name of [
      "Content-Type",
      "X-Server-Time",
      "X-Yukimiru-History-Backend",
      "Retry-After",
    ]) {
      const value = upstream.headers.get(name);
      if (value) headers[name] = value;
    }
    const body = await boundedText(upstream);
    return {
      status: upstream.status,
      body,
      headers,
      expiresAt:
        upstream.status === 200 &&
        upstream.headers.get("Content-Type")?.startsWith("application/json")
          ? Date.now() + cacheTTL(key)
          : 0,
    };
  } catch {
    return errorPacket(502, "Origin unavailable");
  }
}
