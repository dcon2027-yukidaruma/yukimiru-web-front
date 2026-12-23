import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fixture } from "../fixtures";

class Channel extends EventTarget {
  readyState = "open";
  send = vi.fn();
  message(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

class Peer extends EventTarget {
  static instances: Peer[] = [];
  connectionState = "connected";
  iceGatheringState = "complete";
  localDescription = { type: "answer", sdp: "answer" };
  setRemoteDescription = vi.fn(async () => {});
  createAnswer = vi.fn(async () => this.localDescription);
  setLocalDescription = vi.fn(async () => {});
  channel = new Channel();
  createDataChannel = vi.fn(() => this.channel);
  close = vi.fn();
  constructor() {
    super();
    Peer.instances.push(this);
  }
}

const revision = "06fca4400a1b3d45";
const initial = {
  ...fixture,
  candidate_revision: revision,
};
function mockAPI() {
  let snapshot = initial;
  let busy = false;
  const fetchMock = vi.fn(async (url: URL) => {
    switch (url.pathname) {
      case "/api/v1/dashboard":
        expect(url.searchParams.get("cache")).toBe("1");
        return Response.json(snapshot);
      case "/api/v1/realtime/session":
        expect(url.searchParams.get("protocol")).toBe("2");
        return Response.json({
          token: "token",
          sessionDescription: { type: "offer", sdp: "offer" },
        });
      case "/api/v1/realtime/answer":
        if (busy) {
          busy = false;
          return new Response(null, {
            status: 429,
            headers: { "Retry-After": "2" },
          });
        }
        return Response.json({ ok: true });
      case "/api/v1/realtime/channel":
        return Response.json({
          channelId: 4,
          channelName: "readings-v2-simulation",
        });
      default:
        return Response.json({});
    }
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    setSnapshot(value: typeof initial) {
      snapshot = value;
    },
    busyNextAnswer() {
      busy = true;
    },
    count(path: string) {
      return fetchMock.mock.calls.filter(([url]) => url.pathname === path)
        .length;
    },
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SFU_SCALE", "1");
  vi.stubGlobal("RTCPeerConnection", Peer);
  vi.stubGlobal("EventSource", undefined);
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Peer.instances = [];
});

test("scaled SFU reuses a connected peer across route subscribers", async () => {
  const { subscribeRealtime } = await import("../../lib/realtime");
  const api = mockAPI();
  const first = new AbortController(),
    second = new AbortController();
  const ready = vi.fn(),
    messages = vi.fn();
  subscribeRealtime("simulation", first.signal, ready, vi.fn(), vi.fn());
  await vi.advanceTimersByTimeAsync(1);
  expect(ready).toHaveBeenCalledOnce();
  const peer = Peer.instances[0];
  first.abort();
  subscribeRealtime("simulation", second.signal, ready, vi.fn(), messages);
  await vi.advanceTimersByTimeAsync(1);
  expect(ready).toHaveBeenCalledTimes(2);
  peer.channel.message("frame");
  expect(messages).toHaveBeenCalledWith("frame");
  expect(api.count("/api/v1/realtime/session")).toBe(1);
  second.abort();
  await vi.advanceTimersByTimeAsync(3000);
  expect(peer.close).toHaveBeenCalledOnce();
});

test("completion capacity response retries the same admitted session", async () => {
  const { subscribeRealtime } = await import("../../lib/realtime");
  const api = mockAPI();
  api.busyNextAnswer();
  const controller = new AbortController();
  const ready = vi.fn();
  subscribeRealtime("simulation", controller.signal, ready, vi.fn(), vi.fn());
  await vi.advanceTimersByTimeAsync(1);
  expect(api.count("/api/v1/realtime/answer")).toBe(1);
  await vi.advanceTimersByTimeAsync(2001);
  expect(ready).toHaveBeenCalledOnce();
  expect(api.count("/api/v1/realtime/session")).toBe(1);
  expect(api.count("/api/v1/realtime/answer")).toBe(2);
  controller.abort();
  await vi.advanceTimersByTimeAsync(3000);
});

test("compact frames preserve metadata, and heartbeat detects a missed observation", async () => {
  const { useDashboard } = await import("../../lib/use-dashboard");
  const api = mockAPI();
  const { result, unmount } = renderHook(() => useDashboard("simulation"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(result.current.data?.candidate_revision).toBe(revision);
  const peer = Peer.instances[0];
  const latest = { ...initial.latest!, observed_at: "2026-12-21T00:04:00Z" };
  const dashboardRequests = api.count("/api/v1/dashboard");
  const frame = {
    type: "snapshot",
    device_id: initial.device_id,
    source: initial.source,
    latest,
    server_time: "2026-12-21T00:04:01Z",
    stale: false,
    sensor_states: initial.sensor_states,
    candidate_revision: revision,
  };
  act(() => peer.channel.message(JSON.stringify(frame)));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(result.current.data?.latest).toEqual(latest);
  expect(result.current.data?.candidates).toEqual(initial.candidates);
  expect(api.count("/api/v1/dashboard")).toBe(dashboardRequests);
  const newest = { ...latest, observed_at: "2026-12-21T00:05:00Z" };
  api.setSnapshot({ ...initial, latest: newest });
  act(() =>
    peer.channel.message(
      JSON.stringify({
        type: "heartbeat",
        observed_at: newest.observed_at,
        server_time: "2026-12-21T00:05:01Z",
      }),
    ),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(api.count("/api/v1/dashboard")).toBe(dashboardRequests + 1);
  expect(result.current.data?.latest).toEqual(newest);
  unmount();
  await vi.advanceTimersByTimeAsync(3000);
});
