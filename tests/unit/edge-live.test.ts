import { afterEach, expect, test, vi } from "vitest";

class FakeSocket extends EventTarget {
  static OPEN = 1;
  static sockets: FakeSocket[] = [];
  readyState = 1;
  send = vi.fn();
  close = vi.fn(() => this.dispatchEvent(new Event("close")));
  constructor(readonly url: URL) {
    super();
    FakeSocket.sockets.push(this);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  FakeSocket.sockets = [];
});

test("edge live streams snapshots, heartbeats, retries, and aborts", async () => {
  vi.stubEnv("NEXT_PUBLIC_EDGE_API_URL", "https://yukimiru.example");
  vi.resetModules();
  const { subscribeEdgeLive } = await import("../../lib/edge-live");
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.useFakeTimers();
  const controller = new AbortController();
  const ready = vi.fn(),
    lost = vi.fn(),
    message = vi.fn();
  subscribeEdgeLive("measured", controller.signal, ready, lost, message);
  await vi.advanceTimersByTimeAsync(1);
  const socket = FakeSocket.sockets[0];
  expect(socket.url.href).toContain("wss://yukimiru.example/api/v1/live?");
  socket.dispatchEvent(new Event("open"));
  expect(ready).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(socket.send).toHaveBeenCalledWith("ping");
  socket.dispatchEvent(new MessageEvent("message", { data: "pong" }));
  socket.dispatchEvent(new MessageEvent("message", { data: "snapshot" }));
  expect(message).toHaveBeenCalledExactlyOnceWith("snapshot");
  socket.dispatchEvent(new Event("error"));
  expect(lost).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(FakeSocket.sockets).toHaveLength(2);
  controller.abort();
  expect(FakeSocket.sockets[1].close).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(FakeSocket.sockets).toHaveLength(2);
});
