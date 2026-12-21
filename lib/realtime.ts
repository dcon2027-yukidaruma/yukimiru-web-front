import { apiOrigin, deviceId, type Source } from "./dashboard";

const setupTimeout = 45_000;
const heartbeatTimeout = 35_000;
const reconnectDelay = 5_000;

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

async function signalRequest<T>(
  operation: string,
  body: object,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(
    new URL(`/api/v1/realtime/${operation}`, apiOrigin),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    },
  );
  if (operation === "session" && response.status === 404)
    throw new RealtimeUnavailable();
  if (!response.ok) throw new Error("Realtime signaling failed");
  return (await response.json()) as T;
}

export function subscribeRealtime(
  source: Source,
  signal: AbortSignal,
  onReady: () => void,
  onLost: () => void,
  onMessage: (message: string) => void,
) {
  if (typeof RTCPeerConnection !== "function") return;
  let retry: number | undefined;
  let active: AbortController | undefined;

  async function connect() {
    if (signal.aborted) return;
    const controller = new AbortController();
    active = controller;
    const connection = controller.signal;
    let peer: RTCPeerConnection | undefined;
    let heartbeat: number | undefined;
    let unavailable = false;
    const timer = window.setTimeout(() => controller.abort(), setupTimeout);
    function resetHeartbeat() {
      window.clearTimeout(heartbeat);
      heartbeat = window.setTimeout(() => controller.abort(), heartbeatTimeout);
    }
    try {
      const session = await signalRequest<{
        token: string;
        sessionDescription: RTCSessionDescriptionInit;
      }>("session", { device_id: deviceId, source }, connection);
      peer = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
      });
      const pc = peer;
      pc.addEventListener("connectionstatechange", () => {
        if (["failed", "closed", "disconnected"].includes(pc.connectionState))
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
      await signalRequest(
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
        await signalRequest<{
          channelId: number;
          channelName?: string;
        }>("channel", { token: session.token }, connection);
      if (!Number.isInteger(channelId) || channelId < 0 || channelId > 65534)
        throw new Error("Invalid DataChannel ID");
      if (typeof channelName !== "string" || !channelName)
        throw new Error("Invalid DataChannel name");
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
      onReady();
      await new Promise<void>((resolve) => {
        if (connection.aborted) resolve();
        else
          connection.addEventListener("abort", () => resolve(), { once: true });
      });
    } catch (error) {
      unavailable = error instanceof RealtimeUnavailable;
    } finally {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(heartbeat);
      peer?.close();
      if (!signal.aborted) {
        onLost();
        if (!unavailable) retry = window.setTimeout(connect, reconnectDelay);
      }
    }
  }
  void connect();
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(retry);
      active?.abort();
    },
    { once: true },
  );
}
