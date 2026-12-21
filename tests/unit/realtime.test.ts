import { afterEach, describe, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { mergeLiveReading } from "../../lib/dashboard";
import { subscribeRealtime } from "../../lib/realtime";
import { useDashboard } from "../../lib/use-dashboard";
import { fixture } from "../fixtures";

class FakeChannel extends EventTarget {
  readyState = "open";
  send = vi.fn();
  message(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

class FakePeer extends EventTarget {
  static instances: FakePeer[] = [];
  connectionState = "connected";
  iceGatheringState = "complete";
  localDescription = { type: "answer", sdp: "answer" };
  setRemoteDescription = vi.fn(async () => {});
  createAnswer = vi.fn(async () => this.localDescription);
  setLocalDescription = vi.fn(async () => {});
  channel = new FakeChannel();
  createDataChannel = vi.fn(() => this.channel);
  close = vi.fn();
  constructor() {
    super();
    FakePeer.instances.push(this);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  FakePeer.instances = [];
});

describe("Realtime DataChannel", () => {
  test("dashboard displays a pushed measurement and keeps R2 history", async () => {
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    vi.stubGlobal("EventSource", undefined);
    const fetchMock = vi.fn(async (url: URL) => {
      switch (url.pathname) {
        case "/api/v1/dashboard":
          return Response.json(fixture);
        case "/api/v1/realtime/session":
          return Response.json({
            token: "token",
            sessionDescription: { type: "offer", sdp: "offer" },
          });
        case "/api/v1/realtime/answer":
          return Response.json({ ok: true });
        case "/api/v1/realtime/channel":
          return Response.json({ channelId: 4 });
        default:
          return new Response(null, { status: 404 });
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result, unmount } = renderHook(() => useDashboard("simulation"));
    await waitFor(() =>
      expect(FakePeer.instances[0]?.channel.send).toHaveBeenCalledWith("ready"),
    );
    await waitFor(() => expect(result.current.data).toEqual(fixture));
    const latest = { ...fixture.latest!, observed_at: "2026-12-21T00:04:00Z" };
    const fetchCount = fetchMock.mock.calls.length;
    act(() =>
      FakePeer.instances[0].channel.message(
        JSON.stringify({ ...fixture, latest, history: [] }),
      ),
    );
    expect(result.current.data?.latest).toEqual(latest);
    expect(result.current.data?.history).toHaveLength(
      fixture.history.length + 1,
    );
    expect(fetchMock).toHaveBeenCalledTimes(fetchCount);
    unmount();
  });
  test("negotiates the subscriber, acknowledges readiness and receives samples", async () => {
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    const fetchMock = vi.fn(async (url: URL) => {
      switch (url.pathname) {
        case "/api/v1/realtime/session":
          return Response.json({
            token: "token",
            sessionDescription: { type: "offer", sdp: "offer" },
          });
        case "/api/v1/realtime/answer":
          return Response.json({ ok: true });
        case "/api/v1/realtime/channel":
          return Response.json({ channelId: 4 });
        default:
          return new Response(null, { status: 404 });
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const ready = vi.fn();
    const lost = vi.fn();
    const message = vi.fn();
    subscribeRealtime("simulation", controller.signal, ready, lost, message);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    const peer = FakePeer.instances[0];
    expect(peer.createDataChannel).toHaveBeenCalledWith("readings-simulation", {
      negotiated: true,
      id: 4,
    });
    expect(peer.channel.send).toHaveBeenCalledWith("ready");
    peer.channel.message("heartbeat");
    peer.channel.message(JSON.stringify(fixture));
    expect(message).toHaveBeenCalledExactlyOnceWith(JSON.stringify(fixture));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    controller.abort();
    await vi.waitFor(() => expect(peer.close).toHaveBeenCalledOnce());
    expect(lost).not.toHaveBeenCalled();
  });

  test("falls back when the server does not offer Realtime", async () => {
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const controller = new AbortController();
    const lost = vi.fn();
    subscribeRealtime("measured", controller.signal, vi.fn(), lost, vi.fn());
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce());
    expect(FakePeer.instances).toHaveLength(0);
    controller.abort();
  });

  test("merges retries and delayed observations without regressing latest data", () => {
    const latest = {
      ...fixture.latest!,
      observed_at: "2026-12-21T00:03:00.000002Z",
    };
    const delayed = { ...latest, observed_at: "2026-12-21T00:03:00.000001Z" };
    const first = mergeLiveReading(fixture, {
      ...fixture,
      latest,
      history: [],
    });
    const second = mergeLiveReading(first, {
      ...fixture,
      latest: delayed,
      history: [],
      stale: true,
    });
    const retry = mergeLiveReading(second, {
      ...fixture,
      latest: delayed,
      history: [],
    });
    expect(retry.latest).toEqual(latest);
    expect(retry.stale).toBe(false);
    expect(retry.history.slice(-2)).toEqual([delayed, latest]);
    expect(retry.history).toHaveLength(fixture.history.length + 2);
  });
});
