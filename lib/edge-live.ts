import { deviceId, edgeApiOrigin, type Source } from "./dashboard";

// The server uses the hibernation API's automatic ping/pong response, so these
// browser heartbeats do not wake a Durable Object or reach the Go origin.
const pingInterval = 15_000;
const heartbeatTimeout = 35_000;
const connectTimeout = 15_000;

export function subscribeEdgeLive(
  source: Source,
  signal: AbortSignal,
  onReady: () => void,
  onLost: () => void,
  onMessage: (message: string) => void,
) {
  if (signal.aborted || typeof WebSocket !== "function") return;
  const url = new URL("/api/v1/live", edgeApiOrigin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.search = new URLSearchParams({ device_id: deviceId, source }).toString();
  let retry: number | undefined;
  let socket: WebSocket | undefined;
  let failures = 0;
  let heartbeat: number | undefined;
  let ping: number | undefined;

  function clearTimers() {
    window.clearTimeout(heartbeat);
    window.clearInterval(ping);
  }

  function connect() {
    if (signal.aborted) return;
    const current = new WebSocket(url);
    socket = current;
    const resetHeartbeat = () => {
      window.clearTimeout(heartbeat);
      heartbeat = window.setTimeout(() => current.close(), heartbeatTimeout);
    };
    heartbeat = window.setTimeout(() => current.close(), connectTimeout);
    current.addEventListener("open", () => {
      if (signal.aborted || socket !== current) return;
      failures = 0;
      resetHeartbeat();
      ping = window.setInterval(() => {
        if (current.readyState === WebSocket.OPEN) current.send("ping");
      }, pingInterval);
      onReady();
    });
    current.addEventListener("message", (event) => {
      if (signal.aborted || socket !== current) return;
      resetHeartbeat();
      if (typeof event.data === "string" && event.data !== "pong")
        onMessage(event.data);
    });
    current.addEventListener("error", () => current.close());
    current.addEventListener("close", () => {
      if (socket !== current) return;
      socket = undefined;
      clearTimers();
      if (signal.aborted) return;
      onLost();
      const delay = Math.min(30_000, 5_000 * 2 ** Math.min(failures, 3));
      retry = window.setTimeout(connect, delay * (1 + Math.random()));
      failures++;
    });
  }

  retry = window.setTimeout(connect, Math.random() * 2_000);
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(retry);
      clearTimers();
      const current = socket;
      socket = undefined;
      current?.close();
    },
    { once: true },
  );
}
