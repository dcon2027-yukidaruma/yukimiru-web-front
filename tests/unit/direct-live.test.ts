import { afterEach, expect, test, vi } from "vitest";
import { subscribeDirectLive } from "../../lib/direct-live";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen?: () => void;
  onerror?: () => void;
  onmessage?: (event: MessageEvent) => void;
  close = vi.fn();
  constructor(readonly url: URL) {
    FakeEventSource.instances.push(this);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeEventSource.instances = [];
});

test("direct live selects snapshot SSE, relays updates, retries, and aborts", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.spyOn(Math, "random").mockReturnValue(0);
  const controller = new AbortController();
  const ready = vi.fn(),
    lost = vi.fn(),
    received = vi.fn();
  subscribeDirectLive("measured", controller.signal, ready, lost, received);
  await vi.advanceTimersByTimeAsync(1);
  const first = FakeEventSource.instances[0];
  expect(first.url.pathname).toBe("/api/v1/events");
  expect(first.url.searchParams.get("format")).toBe("snapshot");
  first.onopen?.();
  expect(ready).toHaveBeenCalledOnce();
  first.onmessage?.(new MessageEvent("message", { data: "snapshot" }));
  expect(received).toHaveBeenCalledWith("snapshot");
  first.onerror?.();
  expect(first.close).toHaveBeenCalledOnce();
  expect(lost).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(5000);
  expect(FakeEventSource.instances).toHaveLength(2);
  controller.abort();
  expect(FakeEventSource.instances[1].close).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60000);
  expect(FakeEventSource.instances).toHaveLength(2);
});
