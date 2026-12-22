import { useDashboard } from "../../lib/use-dashboard";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { mergeLiveReading, type Source } from "../../lib/dashboard";
import { subscribeRealtime } from "../../lib/realtime";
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

function historyResponse(latest: typeof fixture.latest = null) {
  return Response.json({ latest, samples: latest ? [latest] : [], next: null });
}

async function realtimeResponse(url: URL) {
  switch (url.pathname) {
    case "/api/v1/history":
      return historyResponse();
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
}

class FakeEvents {
  static instances: FakeEvents[] = [];
  onmessage?: (event: MessageEvent) => void;
  close = vi.fn();
  constructor() {
    FakeEvents.instances.push(this);
  }
  refresh() {
    this.onmessage?.(new MessageEvent("message", { data: "refresh" }));
  }
}

function renderHistory() {
  return renderHook(
    ({ source, start, end }) => useDashboard(source, { start, end }),
    { initialProps: { source: "simulation" as Source, start: "", end: "" } },
  );
}

function mockSignaling(channelName?: unknown, data = fixture) {
  const request = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>(
    async (url) => {
      switch (url.pathname) {
        case "/api/v1/dashboard":
          return Response.json(data);
        case "/api/v1/realtime/session":
          return Response.json({
            token: "token",
            sessionDescription: { type: "offer", sdp: "offer" },
          });
        case "/api/v1/realtime/answer":
          return Response.json({ ok: true });
        case "/api/v1/realtime/channel":
          return Response.json({ channelId: 4, channelName });
        default:
          return new Response(null, { status: 404 });
      }
    },
  );
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  vi.stubGlobal("fetch", request);
  return request;
}

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  FakeEvents.instances = [];
  vi.unstubAllEnvs();
  vi.useRealTimers();
  FakePeer.instances = [];
});

describe("Realtime DataChannel", () => {
  test.each([
    ["roof-01", "measured"],
    ["roof-01", "simulation"],
    ["roof-02", "measured"],
    ["roof-02", "simulation"],
  ] as const)(
    "dashboard displays pushed measurements only for %s / %s and keeps R2 history",
    async (device_id, source) => {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", device_id);
      const { useDashboard } = await import("../../lib/use-dashboard");
      const selection = { device_id, source };
      const data = {
        ...fixture,
        ...selection,
        latest: { ...fixture.latest!, ...selection },
        history: fixture.history.map((entry) => ({ ...entry, ...selection })),
      };
      const channelName = `readings-${source}-${device_id}`;
      vi.stubGlobal("EventSource", undefined);
      const fetchMock = mockSignaling(channelName, data);
      const { result, unmount } = renderHook(() => useDashboard(source));
      await waitFor(() =>
        expect(FakePeer.instances[0]?.channel.send).toHaveBeenCalledWith(
          "ready",
        ),
      );
      const session = fetchMock.mock.calls.find(
        ([url]) => url.pathname === "/api/v1/realtime/session",
      )![1];
      expect(session.method).toBe("POST");
      expect(JSON.parse(String(session.body))).toEqual(selection);
      expect(FakePeer.instances[0].createDataChannel).toHaveBeenCalledWith(
        channelName,
        { negotiated: true, id: 4 },
      );
      await waitFor(() => expect(result.current.data).toEqual(data));
      const latest = { ...data.latest, observed_at: "2026-12-21T00:04:00Z" };
      const fetchCount = fetchMock.mock.calls.length;
      const push = (target: typeof selection) =>
        act(() =>
          FakePeer.instances[0].channel.message(
            JSON.stringify({
              ...data,
              ...target,
              latest: { ...latest, ...target },
              history: [],
            }),
          ),
        );
      push({
        device_id: device_id === "roof-01" ? "roof-02" : "roof-01",
        source,
      });
      push({
        device_id,
        source: source === "measured" ? "simulation" : "measured",
      });
      expect(result.current.data).toEqual(data);
      push(selection);
      expect(result.current.data?.latest).toEqual(latest);
      expect(result.current.data?.history).toHaveLength(
        fixture.history.length + 1,
      );
      expect(fetchMock).toHaveBeenCalledTimes(fetchCount);
      unmount();
    },
  );
  test("negotiates the subscriber, acknowledges readiness and receives samples", async () => {
    const fetchMock = mockSignaling();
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

  test.each(["", 42])("rejects an invalid channel name %s", async (name) => {
    mockSignaling(name);
    const controller = new AbortController();
    const lost = vi.fn();
    subscribeRealtime("measured", controller.signal, vi.fn(), lost, vi.fn());
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce());
    expect(FakePeer.instances[0].createDataChannel).not.toHaveBeenCalled();
    controller.abort();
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

  test("spreads initial connections and backs off on capacity errors", async () => {
    vi.useFakeTimers();
    vi.mocked(Math.random).mockReturnValue(0.5);
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "12" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    subscribeRealtime("measured", controller.signal, vi.fn(), vi.fn(), vi.fn());
    await vi.advanceTimersByTimeAsync(2499);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(14_499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(16_999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    controller.abort();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("cancels an offered session when negotiation is interrupted", async () => {
    class WaitingPeer extends FakePeer {
      iceGatheringState = "gathering";
    }
    const fetchMock = mockSignaling();
    vi.stubGlobal("RTCPeerConnection", WaitingPeer);
    const controller = new AbortController();
    subscribeRealtime("measured", controller.signal, vi.fn(), vi.fn(), vi.fn());
    await vi.waitFor(() => expect(FakePeer.instances).toHaveLength(1));
    controller.abort();
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url]) => url.pathname === "/api/v1/realtime/cancel",
        ),
      ).toBe(true),
    );
    const call = fetchMock.mock.calls.find(
      ([url]) => url.pathname === "/api/v1/realtime/cancel",
    )!;
    expect(JSON.parse(String(call[1].body))).toEqual({ token: "token" });
    expect(call[1].keepalive).toBe(true);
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

describe("history subscriptions", () => {
  const start = "2026-12-21";
  const end = "2026-12-21";

  test("cancels superseded queries and routes the same SSE stream to the selected period", async () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    vi.stubGlobal("EventSource", FakeEvents);
    const initial = Promise.withResolvers<Response>();
    const previous = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<(url: URL, options: RequestInit) => Promise<Response>>()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce(historyResponse())
      .mockResolvedValueOnce(historyResponse(fixture.latest))
      .mockImplementation(realtimeResponse);
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender, unmount } = renderHistory();
    const stream = FakeEvents.instances[0];
    rerender({ source: "simulation", start, end: "" });
    rerender({ source: "simulation", start, end });
    expect(FakeEvents.instances).toHaveLength(1);
    expect(stream.close).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(fetchMock.mock.calls[1][1].signal?.aborted).toBe(true);
    await waitFor(() => expect(result.current.data?.history).toEqual([]));
    await act(async () => {
      initial.resolve(historyResponse(fixture.latest));
      previous.resolve(new Response(null, { status: 503 }));
    });
    expect(result.current.error).toBe(false);
    expect(result.current.data?.history).toEqual([]);
    await act(async () => stream.refresh());
    const [url, options] = fetchMock.mock.calls[3];
    expect(url.searchParams.get("start")).toBe(start);
    expect(url.searchParams.get("end")).toBe(end);
    expect(result.current.data?.history).toEqual([fixture.latest]);

    await act(async () => rerender({ source: "measured", start, end }));
    expect(options.signal?.aborted).toBe(true);
    expect(stream.close).toHaveBeenCalledOnce();
    expect(FakeEvents.instances).toHaveLength(2);
    unmount();
    expect(FakeEvents.instances[1].close).toHaveBeenCalledOnce();
  });

  test("reuses one DataChannel across date changes and respects JST day boundaries", async () => {
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    vi.stubGlobal("EventSource", FakeEvents);
    const fetchMock = vi.fn(realtimeResponse);
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender, unmount } = renderHistory();
    await waitFor(() =>
      expect(FakePeer.instances[0]?.channel.send).toHaveBeenCalledWith("ready"),
    );
    const peer = FakePeer.instances[0];
    await act(async () => rerender({ source: "simulation", start, end: "" }));
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    rerender({ source: "simulation", start, end });
    expect(FakeEvents.instances).toHaveLength(1);
    expect(FakePeer.instances).toHaveLength(1);
    expect(peer.close).not.toHaveBeenCalled();
    expect(peer.createDataChannel).toHaveBeenCalledOnce();
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        url.pathname.startsWith("/api/v1/realtime/"),
      ),
    ).toHaveLength(3);

    const push = (observed_at: string) => {
      const latest = { ...fixture.latest!, observed_at };
      act(() =>
        peer.channel.message(
          JSON.stringify({ ...fixture, latest, history: [] }),
        ),
      );
      return latest;
    };
    push("2026-12-20T14:59:59Z");
    const first = push("2026-12-20T15:00:00Z");
    await act(async () => pending.resolve(historyResponse()));
    const last = push("2026-12-21T14:59:59Z");
    const latest = push("2026-12-21T15:00:00Z");
    expect(result.current.data?.history).toEqual([first, last]);
    expect(result.current.data?.latest).toEqual(latest);

    await act(async () => rerender({ source: "measured", start, end }));
    expect(peer.close).toHaveBeenCalledOnce();
    const replacement = FakePeer.instances[1];
    expect(replacement.createDataChannel).toHaveBeenCalledWith(
      "readings-measured",
      expect.anything(),
    );
    unmount();
    await waitFor(() => expect(replacement.close).toHaveBeenCalledOnce());
  });
});
