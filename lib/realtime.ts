import { apiOrigin, deviceId, sfuScale, type Source } from "./dashboard";

const setupTimeout = 45_000;
const heartbeatTimeout = 35_000;
const reconnectDelay = 5_000;
const maxReconnectDelay = 30_000;
const initialSpread = 5_000;

function retryDelay(failures: number, retryAfter: number) {
  if (sfuScale && retryAfter > 0) {
    const base = Math.max(
      retryAfter,
      Math.min(8000, 2000 * 2 ** Math.min(failures, 2)),
    );
    return base + Math.random() * 5000;
  }
  const base = Math.min(
    maxReconnectDelay,
    reconnectDelay * 2 ** Math.min(failures, 3),
  );
  const minimum = Math.max(base, retryAfter);
  return minimum + Math.random() * Math.min(base, maxReconnectDelay);
}

function waitFor(
  target: EventTarget,
  event: string,
  ready: () => boolean,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      target.removeEventListener(event, check);
      signal.removeEventListener("abort", abort);
    }
    function check() {
      if (ready()) {
        cleanup();
        resolve();
      }
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    target.addEventListener(event, check);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else check();
  });
}

class RealtimeUnavailable extends Error {}

class RealtimeBusy extends Error {
  constructor(readonly retryAfter: number) {
    super("Realtime connection capacity reached");
  }
}

async function signalRequest<T>(
  operation: string,
  body: object,
  signal: AbortSignal,
): Promise<T> {
  const url = new URL(`/api/v1/realtime/${operation}`, apiOrigin);
  if (sfuScale && operation === "session")
    url.searchParams.set("protocol", "2");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal,
  });
  if (operation === "session" && response.status === 404)
    throw new RealtimeUnavailable();
  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    throw new RealtimeBusy(
      Number.isFinite(seconds) ? Math.max(0, Math.min(seconds, 60)) * 1_000 : 0,
    );
  }
  if (!response.ok) throw new Error("Realtime signaling failed");
  return (await response.json()) as T;
}

// Completion 429s are sent before the gateway mutates an admitted session.
// Retry only these explicit capacity responses within its existing setup deadline.
async function completeSignaling<T>(
  operation: string,
  body: object,
  signal: AbortSignal,
): Promise<T> {
  for (;;) {
    try {
      return await signalRequest<T>(operation, body, signal);
    } catch (error) {
      if (!sfuScale || !(error instanceof RealtimeBusy) || signal.aborted)
        throw error;
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          window.clearTimeout(timer);
          reject(signal.reason);
        };
        const timer = window.setTimeout(
          () => {
            signal.removeEventListener("abort", abort);
            resolve();
          },
          Math.max(2000, error.retryAfter) + Math.random() * 1500,
        );
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    }
  }
}

function connectRealtime(
  source: Source,
  signal: AbortSignal,
  onReady: () => void,
  onLost: () => void,
  onMessage: (message: string) => void,
) {
  if (signal.aborted || typeof RTCPeerConnection !== "function") return;
  let retry: number | undefined;
  let active: AbortController | undefined;
  let failures = 0;

  async function connect() {
    if (signal.aborted) return;
    const controller = new AbortController();
    active = controller;
    const connection = controller.signal;
    let peer: RTCPeerConnection | undefined;
    let heartbeat: number | undefined;
    let disconnectTimer: number | undefined;
    let heartbeatWindow = heartbeatTimeout;
    let unavailable = false;
    let retryAfter = 0;
    let pendingToken: string | undefined;
    const timer = window.setTimeout(() => controller.abort(), setupTimeout);
    function resetHeartbeat() {
      window.clearTimeout(heartbeat);
      heartbeat = window.setTimeout(() => controller.abort(), heartbeatWindow);
    }
    try {
      const session = await signalRequest<{
        token: string;
        sessionDescription: RTCSessionDescriptionInit;
      }>("session", { device_id: deviceId, source }, connection);
      pendingToken = session.token;
      peer = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
      });
      const pc = peer;
      pc.addEventListener("connectionstatechange", () => {
        window.clearTimeout(disconnectTimer);
        if (pc.connectionState === "disconnected" && sfuScale) {
          disconnectTimer = window.setTimeout(() => {
            if (pc.connectionState === "disconnected") controller.abort();
          }, 5000);
        } else if (
          ["failed", "closed", "disconnected"].includes(pc.connectionState)
        )
          controller.abort();
      });
      await pc.setRemoteDescription(session.sessionDescription);
      await pc.setLocalDescription(await pc.createAnswer());
      await waitFor(
        pc,
        "icegatheringstatechange",
        () => pc.iceGatheringState === "complete",
        connection,
      );
      await completeSignaling(
        "answer",
        { token: session.token, sessionDescription: pc.localDescription },
        connection,
      );
      await waitFor(
        pc,
        "connectionstatechange",
        () => pc.connectionState === "connected",
        connection,
      );
      const { channelId, channelName = `readings-${source}` } =
        await completeSignaling<{
          channelId: number;
          channelName?: string;
        }>("channel", { token: session.token }, connection);
      pendingToken = undefined;
      if (!Number.isInteger(channelId) || channelId < 0 || channelId > 65534)
        throw new Error("Invalid DataChannel ID");
      if (typeof channelName !== "string" || !channelName)
        throw new Error("Invalid DataChannel name");
      if (sfuScale && channelName.startsWith("readings-v2-"))
        heartbeatWindow = 55_000;
      const channel = pc.createDataChannel(channelName, {
        negotiated: true,
        id: channelId,
      });
      channel.addEventListener("close", () => controller.abort());
      channel.addEventListener("error", () => controller.abort());
      channel.addEventListener("message", (event) => {
        if (connection.aborted) return;
        resetHeartbeat();
        if (typeof event.data === "string" && event.data !== "heartbeat")
          onMessage(event.data);
      });
      await waitFor(
        channel,
        "open",
        () => channel.readyState === "open",
        connection,
      );
      // The SFU consumes this first message to open the readiness gate.
      channel.send("ready");
      window.clearTimeout(timer);
      resetHeartbeat();
      failures = 0;
      onReady();
      await new Promise<void>((resolve) => {
        if (connection.aborted) resolve();
        else
          connection.addEventListener("abort", () => resolve(), { once: true });
      });
    } catch (error) {
      unavailable = error instanceof RealtimeUnavailable;
      if (error instanceof RealtimeBusy) retryAfter = error.retryAfter;
    } finally {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(heartbeat);
      window.clearTimeout(disconnectTimer);
      peer?.close();
      if (pendingToken) {
        // Release the server reservation if ICE negotiation failed or this
        // page was closed before the subscriber channel could be allocated.
        void fetch(new URL("/api/v1/realtime/cancel", apiOrigin), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: pendingToken }),
          keepalive: true,
        }).catch(() => {});
      }
      if (!signal.aborted) {
        onLost();
        if (!unavailable) {
          retry = window.setTimeout(connect, retryDelay(failures, retryAfter));
          failures += 1;
        }
      }
    }
  }
  // SSE/polling keeps the dashboard live while new visitors spread their
  // signaling requests over several seconds (for example after a QR scan).
  const delay = Math.random() * initialSpread;
  if (delay > 0) retry = window.setTimeout(connect, delay);
  else void connect();
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(retry);
      active?.abort();
    },
    { once: true },
  );
}

type Listener = {
  ready: () => void;
  lost: () => void;
  message: (message: string) => void;
};
type SharedConnection = {
  controller: AbortController;
  listeners: Set<Listener>;
  ready: boolean;
  idle?: number;
};
const shared = new Map<Source, SharedConnection>();
function dispose(source: Source, connection: SharedConnection) {
  window.clearTimeout(connection.idle);
  connection.controller.abort();
  if (shared.get(source) === connection) shared.delete(source);
}

// Next's route components can briefly unsubscribe while transitioning between
// overview and history. Reattach to the live channel during that grace period.
export function subscribeRealtime(
  source: Source,
  signal: AbortSignal,
  onReady: () => void,
  onLost: () => void,
  onMessage: (message: string) => void,
) {
  if (!sfuScale)
    return connectRealtime(source, signal, onReady, onLost, onMessage);
  if (signal.aborted || typeof RTCPeerConnection !== "function") return;
  for (const [other, connection] of shared) {
    if (other !== source && connection.listeners.size === 0)
      dispose(other, connection);
  }
  let entry = shared.get(source);
  if (!entry) {
    const connection: SharedConnection = {
      controller: new AbortController(),
      listeners: new Set(),
      ready: false,
    };
    entry = connection;
    shared.set(source, connection);
    connectRealtime(
      source,
      connection.controller.signal,
      () => {
        connection.ready = true;
        for (const listener of connection.listeners) listener.ready();
      },
      () => {
        connection.ready = false;
        for (const listener of connection.listeners) listener.lost();
      },
      (message) => {
        for (const listener of connection.listeners) listener.message(message);
      },
    );
  }
  const connection = entry;
  window.clearTimeout(connection.idle);
  const listener = { ready: onReady, lost: onLost, message: onMessage };
  connection.listeners.add(listener);
  if (connection.ready)
    queueMicrotask(() => {
      if (!signal.aborted && connection.ready) onReady();
    });
  signal.addEventListener(
    "abort",
    () => {
      connection.listeners.delete(listener);
      if (connection.listeners.size === 0) {
        if (connection.ready)
          connection.idle = window.setTimeout(
            () => dispose(source, connection),
            3000,
          );
        else dispose(source, connection);
      }
    },
    { once: true },
  );
}
