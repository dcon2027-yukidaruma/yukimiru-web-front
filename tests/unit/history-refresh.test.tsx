import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LegacyHistoryPage as HistoryPage } from "../../app/history/history-page";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { fetchHistoryDashboard, type Sample } from "../../lib/dashboard";
import { useDashboard } from "../../lib/use-dashboard";
import worker from "../history/worker-entry.js";
import { fixture } from "../fixtures";

class Events {
  static current: Events;
  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  constructor() {
    Events.current = this;
  }
  refresh() {
    this.onmessage?.({ data: "refresh" });
  }
  close() {}
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const sample = (offset: number): Sample => ({
  ...fixture.latest!,
  observed_at: new Date(Date.UTC(2026, 11, 21) + offset).toISOString(),
});

function historyStore(count: number, listLimit = 1000) {
  const values = new Map<string, Sample>();
  const versions = new Map<string, string>();
  let sequence = 0;
  function keyFor(row: Sample) {
    const reversed =
      (1n << 63n) - 1n - BigInt(Date.parse(row.observed_at)) * 1000n;
    return `readings/v1/simulation/cm9vZi0wMQ/${String(reversed).padStart(20, "0")}.json`;
  }
  function put(row: Sample) {
    const key = keyFor(row);
    values.set(key, row);
    versions.set(key, String(++sequence));
  }
  function remove(row: Sample) {
    const key = keyFor(row);
    values.delete(key);
    versions.delete(key);
  }
  for (let i = 0; i < count; i++) put(sample(i * 1000));
  const get = vi.fn(async (key: string) => ({
    json: async () => values.get(key),
    etag: versions.get(key),
    size: 500,
  }));
  const list = vi.fn(
    async ({
      startAfter = "",
      limit,
    }: {
      startAfter?: string;
      limit: number;
    }) => {
      const keys = [...values.keys()].sort().filter((key) => key > startAfter);
      const objects = keys
        .slice(0, Math.min(listLimit, limit))
        .map((key) => ({ key, size: 500, etag: versions.get(key) }));
      return { objects, truncated: keys.length > objects.length };
    },
  );
  const probeBytes: number[] = [];
  const fetch = vi.fn(async (url: URL) => {
    const response = await worker.fetch(new Request(url), {
      READINGS: { get, list },
    });
    if (url.searchParams.get("revision"))
      probeBytes.push((await response.clone().arrayBuffer()).byteLength);
    return response;
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("EventSource", Events);
  return { fetch, get, list, put, remove, probeBytes };
}

test("initial and periodic SSE refreshes validate 1,000 readings without downloading them again; reconnect detects a late arrival", async () => {
  const store = historyStore(1000);
  const { result } = renderHook(() =>
    useDashboard("simulation", { start: "", end: "" }),
  );
  act(() => Events.current.refresh());
  await waitFor(() => {
    expect(result.current.data?.history).toHaveLength(1000);
    expect(store.probeBytes).toHaveLength(1);
    expect(store.fetch).toHaveBeenCalledTimes(11);
  });
  expect(store.get).toHaveBeenCalledTimes(1000);
  const previous = result.current.data!.history;
  expect(previous[0]).toEqual(sample(0));
  expect(result.current.data!.history_limited).toBe(false);
  act(() => Events.current.refresh());
  await waitFor(() => expect(store.probeBytes).toHaveLength(2));
  expect(store.fetch).toHaveBeenCalledTimes(12);
  expect(Math.max(...store.probeBytes)).toBeLessThan(200);
  expect(store.get).toHaveBeenCalledTimes(1000);
  expect(result.current.data?.history).toBe(previous);
  act(() => Events.current.onerror?.());
  const late = sample(123_500);
  store.put(late);
  act(() => Events.current.refresh());
  await waitFor(() => expect(result.current.data?.history).toHaveLength(1001));
  expect(result.current.data?.history_limited).toBe(false);
  expect(result.current.data?.history[0]).toEqual(sample(0));
  expect(result.current.data?.history[124]).toEqual(late);
  expect(result.current.data?.latest).toEqual(previous.at(-1));
  expect(store.get).toHaveBeenCalledTimes(1001);
  expect(store.fetch).toHaveBeenCalledTimes(14);
});

test("appends, backfills, replacements and removals synchronize only missing object versions", async () => {
  const store = historyStore(1000);
  const signal = new AbortController().signal;
  const load = (previous?: Awaited<ReturnType<typeof fetchHistoryDashboard>>) =>
    fetchHistoryDashboard("simulation", signal, "", "", { previous });
  const first = await load();
  expect(store.get).toHaveBeenCalledTimes(1000);
  store.get.mockClear();
  store.list.mockClear();
  store.fetch.mockClear();

  const newest = sample(1_000_000);
  const late = sample(123_500);
  const replaced = { ...sample(400_000), readings: {} };
  store.put(newest);
  store.put(late);
  store.put(replaced);
  store.remove(sample(500_000));
  const updated = await load(first);
  expect(updated.history).toHaveLength(1001);
  expect(updated.history[0]).toEqual(sample(0));
  expect(updated.history).toContainEqual(late);
  expect(updated.history).toContainEqual(replaced);
  expect(updated.history).not.toContainEqual(sample(500_000));
  expect(updated.latest).toEqual(newest);
  expect(updated.history_limited).toBe(false);
  expect(store.get).toHaveBeenCalledTimes(3);
  expect(store.list).toHaveBeenCalledTimes(2);
  expect(store.fetch).toHaveBeenCalledTimes(2);

  store.get.mockClear();
  store.list.mockClear();
  const unchanged = await load(updated);
  expect(unchanged.history).toBe(updated.history);
  expect(store.get).not.toHaveBeenCalled();
  expect(store.list).toHaveBeenCalledTimes(2);
});

test("a legacy limited manifest falls back to complete cursor pages", async () => {
  const store = historyStore(1001);
  const load = (previous?: Awaited<ReturnType<typeof fetchHistoryDashboard>>) =>
    fetchHistoryDashboard("simulation", new AbortController().signal, "", "", {
      previous,
    });
  const first = await load();
  const realFetch = store.fetch.getMockImplementation()!;
  store.fetch.mockImplementation(async (url) => {
    const legacy = new URL(url);
    legacy.searchParams.delete("full");
    return realFetch(legacy);
  });
  store.put(sample(1_001_000));
  const updated = await load(first);
  expect(updated.history).toHaveLength(1002);
  expect(updated.history[0]).toEqual(sample(0));
  expect(updated.history.at(-1)).toEqual(sample(1_001_000));
});

test("the first page remains readable after a later failure, and the retry does not reuse a partial snapshot", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
  const store = historyStore(101);
  const second = Promise.withResolvers<Response>();
  const realFetch = store.fetch.getMockImplementation()!;
  store.fetch
    .mockImplementationOnce(realFetch)
    .mockImplementationOnce(() => second.promise);
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  const table = within(await screen.findByRole("table"));
  expect(table.getAllByRole("row")).toHaveLength(26);
  expect(screen.getByText("履歴を読み込んでいます…").classList).toContain(
    "visually-hidden",
  );
  expect(screen.queryByText(/最新1,000件/)).toBeNull();
  second.resolve(new Response(null, { status: 503 }));
  expect(await screen.findByText(/残りの履歴を取得できません/)).toBeTruthy();
  expect(table.getAllByRole("row")).toHaveLength(26);
  act(() => Events.current.refresh());
  expect(await screen.findByText(/1–25 \/ 101件/)).toBeTruthy();
  expect(
    screen.queryByText(/履歴を読み込んでいます|残りの履歴を取得できません/),
  ).toBeNull();
  expect(store.fetch).toHaveBeenCalledTimes(4);
});

test("a changed period starts a new snapshot; an unchanged historical range still updates global latest", async () => {
  const store = historyStore(130, 60);
  const date = "2026-12-21";
  const { result, rerender } = renderHook(
    (day) => useDashboard("simulation", { start: day, end: day }),
    { initialProps: date },
  );
  await waitFor(() => expect(result.current.data?.history).toHaveLength(130));
  const history = result.current.data!.history;
  const reads = store.get.mock.calls.length;
  const recent = sample(86_400_000);
  store.put(recent);
  act(() => Events.current.refresh());
  await waitFor(() => expect(result.current.data?.latest).toEqual(recent));
  expect(result.current.data?.history).toBe(history);
  expect(store.fetch).toHaveBeenCalledTimes(5);
  expect(store.get).toHaveBeenCalledTimes(reads + 1);
  rerender("2026-12-22");
  await waitFor(() => expect(result.current.data?.history).toEqual([recent]));
  const late = sample(500);
  store.put(late);
  rerender(date);
  await waitFor(() => expect(result.current.data?.history).toHaveLength(131));
  expect(result.current.data?.history[1]).toEqual(late);
});

test("an unchanged response cannot complete a load without a verified previous snapshot", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ unchanged: true, latest: null }),
  );
  await expect(
    fetchHistoryDashboard("simulation", new AbortController().signal, "", ""),
  ).rejects.toThrow("履歴データの形式");
});

test("a notice received between pages rechecks the first page before reusing completed history", async () => {
  const store = historyStore(101);
  const gate = Promise.withResolvers<void>();
  const realFetch = store.fetch.getMockImplementation()!;
  store.fetch
    .mockImplementationOnce(realFetch)
    .mockImplementationOnce(async (url) => {
      await gate.promise;
      return realFetch(url);
    });
  const { result } = renderHook(() =>
    useDashboard("simulation", { start: "", end: "" }),
  );
  await waitFor(() => expect(result.current.data?.history_pending).toBe(true));
  expect(result.current.data?.history_entries).toBeUndefined();
  store.put(sample(55_500));
  act(() => {
    Events.current.refresh();
    Events.current.refresh();
    gate.resolve();
  });
  await waitFor(() => expect(result.current.data?.history).toHaveLength(102));
  expect(result.current.data?.history_pending).toBe(false);
  expect(result.current.data?.history[56]).toEqual(sample(55_500));
  expect(store.fetch).toHaveBeenCalledTimes(4);
});
