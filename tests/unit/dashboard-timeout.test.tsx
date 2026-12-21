import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MeasurementStatus } from "../../app/measurement-page";
import { useDashboard } from "../../lib/use-dashboard";
import { fixture } from "../fixtures";

const period = { start: "", end: "" };
const request = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const signal = (index: number) => request.mock.calls[index][1].signal!;
const advance = (ms: number) =>
  act(async () => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request.mockReset());
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("a stalled initial request shows a failure until the next successful poll", async () => {
  function Status() {
    return <MeasurementStatus {...useDashboard("simulation")} />;
  }
  const stalled = Promise.withResolvers<Response>();
  request
    .mockReturnValueOnce(stalled.promise)
    .mockResolvedValueOnce(Response.json(fixture));
  render(<Status />);
  await advance(14_999);
  expect(signal(0).aborted).toBe(false);
  expect(screen.getByText("データを読み込んでいます…")).toBeTruthy();
  await advance(1);
  expect(signal(0).aborted).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain(
    "データを取得できませんでした",
  );
  await advance(15_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(signal(1).aborted).toBe(false);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("データを読み込んでいます…")).toBeNull();
});

test("a stalled refresh body retains the last reading and cannot overwrite the retry", async () => {
  const stalled = Promise.withResolvers<unknown>();
  const response = Response.json({});
  vi.spyOn(response, "json").mockReturnValue(stalled.promise);
  const updated = { ...fixture, stale: true };
  request
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(response)
    .mockResolvedValueOnce(Response.json(updated));
  const { result } = renderHook(() => useDashboard("simulation"));
  await advance(45_000);
  expect(signal(1).aborted).toBe(true);
  expect(result.current.error).toBe(true);
  expect(result.current.data).toEqual(fixture);
  await advance(15_000);
  expect(result.current.error).toBe(false);
  expect(result.current.data).toEqual(updated);
  await act(async () => stalled.resolve(fixture));
  expect(result.current.data).toEqual(updated);
});

test("a timeout releases exactly one refresh queued by repeated notifications", async () => {
  class Events {
    static current: Events;
    onmessage?: (event: { data: string }) => void;
    close = vi.fn();
    constructor() {
      Events.current = this;
    }
  }
  vi.stubGlobal("EventSource", Events);
  const retry = Promise.withResolvers<Response>();
  request
    .mockReturnValueOnce(Promise.withResolvers<Response>().promise)
    .mockReturnValueOnce(retry.promise);
  const { result } = renderHook(() => useDashboard("simulation"));
  Events.current.onmessage?.({ data: "refresh" });
  Events.current.onmessage?.({ data: "refresh" });
  expect(request).toHaveBeenCalledOnce();
  await advance(15_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(result.current.error).toBe(true);
  await act(async () => retry.resolve(Response.json(fixture)));
  expect(result.current.data).toEqual(fixture);
  expect(result.current.error).toBe(false);
  await advance(30_000);
  expect(request).toHaveBeenCalledTimes(2);
});

test("history bounds each page separately and restarts from the first page after a timeout", async () => {
  const first = {
    latest: fixture.latest,
    samples: [fixture.latest],
    next: "older",
  };
  const last = { latest: null, samples: [fixture.history[1]], next: null };
  const cursors: (string | null)[] = [];
  const stalled = Promise.withResolvers<Response>();
  request.mockImplementation(async (url) => {
    const cursor = url.searchParams.get("cursor");
    cursors.push(cursor);
    if (cursors.length === 1)
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    if (cursors.length === 2) return stalled.promise;
    return Response.json(cursor ? last : first);
  });
  const { result } = renderHook(() => useDashboard("simulation", period));
  await advance(24_999);
  expect(signal(1).aborted).toBe(false);
  expect(result.current.error).toBe(false);
  await advance(1);
  expect(signal(1).aborted).toBe(true);
  expect(result.current.error).toBe(true);
  await advance(5_000);
  expect(cursors).toEqual([null, "older", null, "older"]);
  expect(result.current.error).toBe(false);
  expect(result.current.data?.history).toEqual([
    fixture.history[1],
    fixture.latest,
  ]);
});

test("an initial history timeout does not trigger the development dashboard fallback", async () => {
  request
    .mockReturnValueOnce(Promise.withResolvers<Response>().promise)
    .mockResolvedValueOnce(
      Response.json({ latest: null, samples: [], next: null }),
    );
  const { result } = renderHook(() => useDashboard("simulation", period));
  await advance(15_000);
  expect(request).toHaveBeenCalledOnce();
  expect(result.current.error).toBe(true);
  await advance(15_000);
  expect(request.mock.calls[1][0].pathname).toBe("/api/v1/history");
  expect(result.current.error).toBe(false);
  expect(result.current.data?.history).toEqual([]);
});

test("period changes and unmounts cancel stalled requests without reporting errors or retrying", async () => {
  request.mockImplementation(() => Promise.withResolvers<Response>().promise);
  const { result, rerender, unmount } = renderHook(
    (start: string) => useDashboard("simulation", { start, end: "" }),
    { initialProps: "" },
  );
  await advance(5_000);
  rerender("2026-12-21");
  expect(signal(0).aborted).toBe(true);
  await advance(10_000);
  expect(signal(1).aborted).toBe(false);
  expect(result.current.error).toBe(false);
  unmount();
  expect(signal(1).aborted).toBe(true);
  await advance(60_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
