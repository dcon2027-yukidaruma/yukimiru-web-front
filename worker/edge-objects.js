import { DurableObject } from "cloudflare:workers";
import {
  cacheTTL,
  dashboardKey,
  errorPacket,
  fetchPublic,
  liveKey,
  liveSelection,
  SHARD_CAPACITY,
  SHARDS,
  POLL_INTERVAL,
  LEASE_DURATION,
  LEASE_INTERVAL,
} from "./edge-protocol.js";

// Fixed, randomly chosen replicas bound cold bursts to at most SHARDS
// origin fetches per key. Only fulfilled JSON packets cross the RPC boundary.
export class ReadRelay extends DurableObject {
  entries = new Map();
  pending = new Map();
  bytes = 0;

  async read(key) {
    if (!cacheTTL(key)) return errorPacket(400, "Invalid read route");
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.bytes -= entry.body.length;
      if (entry.expiresAt > Date.now()) {
        this.entries.set(key, entry);
        this.bytes += entry.body.length;
        return entry;
      }
    }
    const existing = this.pending.get(key);
    if (existing) return existing;
    if (this.pending.size >= 2)
      return errorPacket(429, "Read capacity reached", 2);
    const job = fetchPublic(this.env, key);
    this.pending.set(key, job);
    try {
      const packet = await job;
      const size = packet.body.length;
      const capacity = 4 * 1024 * 1024;
      if (packet.expiresAt > Date.now() && size <= capacity) {
        while (this.entries.size >= 64 || this.bytes + size > capacity) {
          const oldest = this.entries.keys().next().value;
          this.bytes -= this.entries.get(oldest).body.length;
          this.entries.delete(oldest);
        }
        this.entries.set(key, packet);
        this.bytes += size;
      }
      return packet;
    } finally {
      this.pending.delete(key);
    }
  }
}

// Each shard terminates at most 512 hibernateable viewer connections. The
// coordinator alone accesses the origin for the live feed.
export class LiveShard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new globalThis.WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  async fetch(request) {
    const url = new URL(request.url);
    const selection = liveSelection(url, this.env);
    const shard = Number(url.searchParams.get("shard"));
    if (
      !selection ||
      !Number.isInteger(shard) ||
      shard < 0 ||
      shard >= SHARDS ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    ) {
      return new Response("Invalid subscription", { status: 400 });
    }
    const count = this.ctx.getWebSockets().length;
    if (count >= SHARD_CAPACITY)
      return new Response("Shard busy", { status: 429 });
    const [client, server] = Object.values(new globalThis.WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ...selection, shard });
    if (count === 0) await this.ctx.storage.setAlarm(Date.now() + 1);
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) return;
    const { device, source, shard } = sockets[0].deserializeAttachment();
    let delay = LEASE_INTERVAL;
    try {
      await this.env.LIVE_COORDINATORS.getByName(
        liveKey({ device, source }),
      ).renew({ device, source, shard });
    } catch {
      delay = POLL_INTERVAL;
    } finally {
      // The attachment and alarm survive hibernation, so leases are renewed
      // even after runtime eviction. Empty shards stop polling entirely.
      if (this.ctx.getWebSockets().length > 0)
        await this.ctx.storage.setAlarm(Date.now() + delay);
    }
  }

  publish(message) {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        try {
          socket.close(1011, "Delivery failed");
        } catch {
          /* Connection already closed. */
        }
      }
    }
  }

  webSocketMessage(socket) {
    // "ping" is handled by the hibernation auto-response and doesn't run JS.
    // The live channel is server-to-browser only.
    socket.close(1008, "Read-only subscription");
  }

  webSocketClose(socket) {
    socket.close();
  }

  webSocketError(socket) {
    try {
      socket.close(1011, "Connection failed");
    } catch {
      /* Already closed. */
    }
  }
}

export class LiveCoordinator extends DurableObject {
  lastBody;
  delivered = new Set();

  async renew({ device, source, shard }) {
    await this.ctx.storage.put(`lease:${shard}`, {
      device,
      source,
      shard,
      expiresAt: Date.now() + LEASE_DURATION,
    });
    if ((await this.ctx.storage.getAlarm()) === null)
      await this.ctx.storage.setAlarm(Date.now() + 1);
  }

  async alarm() {
    const leases = await this.ctx.storage.list({ prefix: "lease:" });
    const active = [];
    for (const lease of leases.values()) {
      if (lease.expiresAt > Date.now()) active.push(lease);
      else this.delivered.delete(lease.shard);
    }
    if (active.length === 0) return;
    try {
      const selection = active[0];
      const packet = await fetchPublic(this.env, dashboardKey(selection));
      if (packet.status !== 200) return;
      const snapshot = JSON.parse(packet.body);
      // server_time changes on every poll even if no observation has arrived.
      // Keep it in the frame, but avoid broadcasting otherwise equal data.
      const fingerprint = JSON.stringify({
        ...snapshot,
        server_time: undefined,
      });
      if (this.lastBody !== fingerprint) {
        this.lastBody = fingerprint;
        this.delivered.clear();
      }
      const targets = active.filter(
        (lease) => !this.delivered.has(lease.shard),
      );
      for (let start = 0; start < targets.length; start += 6) {
        await Promise.allSettled(
          targets.slice(start, start + 6).map(async (lease) => {
            await this.env.LIVE_SHARDS.getByName(
              `${liveKey(lease)}:${lease.shard}`,
            ).publish(packet.body);
            this.delivered.add(lease.shard);
          }),
        );
      }
    } catch {
      // The next alarm reconciles any transient failure or invalid origin body.
      console.warn(JSON.stringify({ event: "live_snapshot_failed" }));
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + POLL_INTERVAL);
    }
  }
}
