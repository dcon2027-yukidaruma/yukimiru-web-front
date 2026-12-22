import {
  cacheTTL,
  errorPacket,
  liveKey,
  liveSelection,
  packetResponse,
  randomShard,
  readKey,
  SHARDS,
} from "./edge-protocol.js";

export async function edgeRoute(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === "/api/v1/live") {
    if (
      request.method !== "GET" ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    ) {
      return new Response("WebSocket required", { status: 426 });
    }
    const origin = request.headers.get("Origin");
    const selection = liveSelection(url, env);
    if (!selection || (origin && origin !== url.origin))
      return new Response("Invalid subscription", { status: 400 });
    if (!env.LIVE_SHARDS)
      return new Response("Live service unavailable", { status: 503 });
    const first = randomShard();
    for (let attempt = 0; attempt < 3; attempt++) {
      const shard = (first + attempt) % SHARDS;
      const forwarded = new URL(request.url);
      forwarded.searchParams.set("shard", String(shard));
      const result = await env.LIVE_SHARDS.getByName(
        `${liveKey(selection)}:${shard}`,
      ).fetch(new Request(forwarded, request));
      if (result.status !== 429) return result;
    }
    return new Response("Live connections busy", {
      status: 429,
      headers: { "Retry-After": "2" },
    });
  }
  if (!cacheTTL(url.pathname)) return undefined;
  if (request.method !== "GET")
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "GET" },
    });
  const key = readKey(url);
  if (!key) return packetResponse(errorPacket(400, "Invalid read query"));
  if (!env.READ_RELAYS)
    return packetResponse(errorPacket(503, "Read service unavailable"));
  const cacheKey = new Request(new URL(key, url.origin));
  const cache = globalThis.caches?.default;
  const cached = cache && (await cache.match(cacheKey).catch(() => undefined));
  if (cached) {
    const headers = new Headers(cached.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(cached.body, { status: cached.status, headers });
  }
  let packet;
  try {
    const first = randomShard();
    for (let attempt = 0; attempt < 3; attempt++) {
      const shard = (first + attempt) % SHARDS;
      packet = await env.READ_RELAYS.getByName(
        `read:${url.pathname}:${shard}`,
      ).read(key);
      if (packet.status !== 429) break;
    }
  } catch {
    return packetResponse(errorPacket(503, "Read service unavailable", 2));
  }
  const seconds = Math.floor((packet.expiresAt - Date.now()) / 1000);
  if (cache && ctx && seconds > 0) {
    ctx.waitUntil(
      cache.put(cacheKey, packetResponse(packet, seconds)).catch(() => {}),
    );
  }
  return packetResponse(packet);
}
