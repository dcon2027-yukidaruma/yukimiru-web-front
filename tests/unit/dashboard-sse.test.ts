import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { subscribeRealtime } from "../../lib/realtime";
import { useDashboard } from "../../lib/use-dashboard";
import { fixture } from "../fixtures";

vi.mock("../../lib/realtime", () => ({ subscribeRealtime: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-21T00:03:00Z"),
    toFake: [
      "Date",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup() {
  const streams: Stream[] = [];
  class Stream {
    onmessage?: (event: MessageEvent) => void;
    onerror?: () => void;
    close = vi.fn();

    constructor() {
      streams.push(this);
    }

    async emit(data = "refresh") {
      await act(async () =>
        this.onmessage?.(new MessageEvent("message", { data })),
      );
    }
  }
  vi.stubGlobal("EventSource", Stream);
  const fetch = vi.fn(async () => Response.json(fixture));
  vi.stubGlobal("fetch", fetch);
  const { result, unmount } = renderHook(() => useDashboard("simulation"));
  const [, , ready, lost] = vi.mocked(subscribeRealtime).mock.lastCall!;
  return { streams, fetch, result, unmount, ready, lost };
}

async function advance(ms: number) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
}

test("silent SSE triggers an immediate check and polls until valid notifications resume", async () => {
  const {
    streams: [stream],
    fetch,
    result,
  } = setup();
  await stream.emit();
  expect(fetch).toHaveBeenCalledTimes(2);
  fetch.mockRejectedValueOnce(new Error("offline"));
  await advance(60_000);
  await stream.emit("unknown");
  await advance(29_999);
  expect(fetch).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(result.current.error).toBe(true);
  expect(result.current.data?.latest).toEqual(fixture.latest);

  fetch.mockResolvedValueOnce(Response.json({ ...fixture, stale: true }));
  await advance(30_000);
  expect(result.current.error).toBe(false);
  expect(result.current.data?.stale).toBe(true);
  await advance(30_000);
  expect(fetch).toHaveBeenCalledTimes(5);

  await stream.emit();
  await advance(60_000);
  expect(fetch).toHaveBeenCalledTimes(6);
  await stream.emit();
  await advance(60_000);
  expect(fetch).toHaveBeenCalledTimes(7);
  await advance(30_000);
  expect(fetch).toHaveBeenCalledTimes(8);
  expect(vi.getTimerCount()).toBe(1);
});

test("SSE failure cancels the silence check and leaves one poller on repeated errors", async () => {
  const {
    streams: [stream],
    fetch,
  } = setup();
  await stream.emit();
  await advance(10_000);
  stream.onerror?.();
  stream.onerror?.();
  expect(vi.getTimerCount()).toBe(1);
  await advance(90_000);
  expect(fetch).toHaveBeenCalledTimes(5);
});

test("silence during HTTP retries keeps polling without issuing a duplicate request", async () => {
  const {
    streams: [stream],
    fetch,
  } = setup();
  await stream.emit();
  fetch.mockImplementation(async () => new Response(null, { status: 503 }));
  await stream.emit();
  await advance(90_000);
  expect(fetch).toHaveBeenCalledTimes(6);
  fetch.mockResolvedValueOnce(Response.json(fixture));
  await advance(60_000);
  expect(fetch).toHaveBeenCalledTimes(8);
  expect(vi.getTimerCount()).toBe(1);
});

test("WebRTC replaces the SSE timer and unmount releases the resumed subscription", async () => {
  const { streams, fetch, ready, lost, unmount } = setup();
  await streams[0].emit();
  await act(async () => ready());
  expect(streams[0].close).toHaveBeenCalledOnce();
  await streams[0].emit();
  await advance(90_000);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(1);

  await act(async () => lost());
  await streams[1].emit();
  expect(vi.getTimerCount()).toBe(1);
  await advance(60_000);
  expect(fetch).toHaveBeenCalledTimes(6);
  unmount();
  expect(streams[1].close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  await streams[1].emit();
  await advance(120_000);
  expect(fetch).toHaveBeenCalledTimes(6);
});
