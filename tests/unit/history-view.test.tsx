import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { HistoryPage } from "../../app/history/history-page";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { applyHistoryView, useHistoryView } from "../../lib/history-view";

const date = "2026-12-22T00:00:00Z";
const nextDate = "2026-12-22T00:01:00Z";
const start = Date.parse(date) / 1000;
const record = { date, value: 3, state: "ok" as const };
const bucket = {
  start,
  count: 50,
  valid: 49,
  states: { ok: 49, missing: 1 },
  points: [
    { date, value: 3 },
    { date: nextDate, value: 8, break_before: true },
  ],
};
const full = {
  revision: "1",
  step: 60,
  anchor: date,
  latest_at: date,
  server_time: date,
  reset: true,
  buckets: [bucket],
  records: [record],
  page: 0,
};

class Events {
  static current: Events;
  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  constructor() {
    Events.current = this;
  }
  close() {}
  refresh() {
    this.onmessage?.({ data: "refresh" });
  }
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

test("replaces only the changed buckets and removes empty buckets", () => {
  const previous = applyHistoryView(null, full);
  const next = applyHistoryView(previous, {
    ...full,
    revision: "2",
    reset: false,
    buckets: [
      { ...bucket, count: 0, valid: 0, states: {}, points: [] },
      { ...bucket, start: start + 60 },
    ],
  });
  expect(next.buckets.map((entry) => entry.start)).toEqual([start + 60]);
  const changed = { ...record, date: nextDate, value: 5 };
  const patched = applyHistoryView(previous, {
    ...full,
    revision: "2",
    reset: false,
    buckets: [],
    records: [changed],
    record_dates: [nextDate, date],
  });
  expect(patched.records).toEqual([changed, record]);
  const removed = applyHistoryView(patched, {
    ...full,
    revision: "3",
    reset: false,
    buckets: [],
    records: [],
    record_dates: [date],
  });
  expect(removed.records).toEqual([record]);
  expect(
    applyHistoryView(next, {
      revision: "2",
      server_time: nextDate,
      unchanged: true,
    }).buckets,
  ).toBe(next.buckets);
});

test("merges successive deltas while reading and clears deferred records on filter change", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("EventSource", Events);
  const later = "2026-12-22T00:02:00Z";
  const responses = [
    full,
    {
      ...full,
      revision: "2",
      reset: false,
      records: [{ ...record, date: nextDate }],
      record_dates: [nextDate, date],
    },
    {
      ...full,
      revision: "3",
      reset: false,
      records: [{ ...record, date: later }],
      record_dates: [later, nextDate, date],
    },
    { ...full, revision: "4" },
    { ...full, revision: "5", records: [] },
  ];
  const requests: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      requests.push(url);
      return Response.json(responses.shift());
    }),
  );
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  const table = await screen.findByRole("table");
  const dates = () =>
    Array.from(table.querySelectorAll("time"), (time) => time.dateTime);
  vi.stubGlobal("scrollY", 900);
  fireEvent.scroll(window);
  await act(async () => Events.current.refresh());
  await act(async () => Events.current.refresh());
  expect(requests[2].searchParams.get("since")).toBe("2");
  expect(dates()).toEqual([date]);
  expect(screen.getByText(/自動で反映/)).toBeTruthy();
  vi.stubGlobal("scrollY", 0);
  fireEvent.scroll(window);
  expect(dates()).toEqual([later, nextDate, date]);
  expect(screen.queryByText(/自動で反映/)).toBeNull();
  vi.stubGlobal("scrollY", 900);
  await act(async () => Events.current.refresh());
  expect(screen.getByText(/自動で反映/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("状態"), {
    target: { value: "missing" },
  });
  await waitFor(() => expect(requests).toHaveLength(5));
  vi.stubGlobal("scrollY", 0);
  fireEvent.scroll(window);
  expect(dates()).toEqual([]);
  expect(screen.queryByText(/自動で反映/)).toBeNull();
});

test("pages from the visible revision and never applies an older deferred page after navigation", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("EventSource", Events);
  const fetch = vi.fn(async (url: URL) => {
    if (url.searchParams.get("mode") === "page")
      return Response.json({ ...full, page: 1, revision: "2" });
    if (url.searchParams.has("since"))
      return Response.json({
        ...full,
        revision: "2",
        records: [{ ...record, date: nextDate }],
      });
    return Response.json({
      ...full,
      revision: fetch.mock.calls.length === 1 ? "1" : "3",
    });
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() =>
    useHistoryView("simulation", {
      metric: "am2302:temperature_c",
      start: "",
      end: "",
      state: "all",
    }),
  );
  await waitFor(() => expect(result.current.data?.revision).toBe("1"));
  vi.stubGlobal("scrollY", 900);
  await act(async () => Events.current.refresh());
  expect(result.current.autoApply).toBe(true);
  await act(async () => result.current.onPageChange(1));
  expect(fetch.mock.calls[2][0].searchParams.get("snapshot")).toBe("1");
  expect(result.current.autoApply).toBe(false);
  vi.stubGlobal("scrollY", 0);
  fireEvent.scroll(window);
  expect(result.current.data?.page).toBe(1);
  expect(result.current.pending).toBe(true);
  await act(async () => result.current.resetPage());
  expect(result.current.data?.revision).toBe("3");
  expect(result.current.pending).toBe(false);
});

test("history renders exact aggregates, pages on the server and checks for new arrivals while paging", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("EventSource", Events);
  let changed = false;
  const requests: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      requests.push(new URL(url));
      const mode = url.searchParams.get("mode");
      if (mode === "check")
        return Response.json({
          revision: changed ? "2" : "1",
          latest_at: nextDate,
          server_time: nextDate,
        });
      if (mode === "page")
        return Response.json({
          revision: "1",
          latest_at: date,
          server_time: date,
          page: 1,
          records: [{ ...record, date: "2026-12-21T23:59:00Z" }],
        });
      if (url.searchParams.has("since"))
        return Response.json({
          revision: "1",
          server_time: nextDate,
          unchanged: true,
        });
      return Response.json({ ...full, revision: changed ? "2" : "1" });
    }),
  );
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  const summary = within(await screen.findByLabelText("計測の集計"));
  expect(summary.getByText("有効な計測値").textContent).toContain("49件");
  expect(summary.getByText("取得できなかった計測値").textContent).toContain(
    "1件",
  );
  expect(requests[0].pathname).toBe("/api/v1/history/view");
  expect(requests).toHaveLength(1);
  act(() => Events.current.refresh());
  await waitFor(() => expect(requests[1].searchParams.get("since")).toBe("1"));
  fireEvent.click(screen.getByRole("button", { name: "次へ" }));
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "2ページ目" })
        .getAttribute("aria-current"),
    ).toBe("page"),
  );
  expect(requests[2].searchParams.get("mode")).toBe("page");
  expect(requests[2].searchParams.get("snapshot")).toBe("1");
  changed = true;
  act(() => Events.current.refresh());
  const refresh = await screen.findByRole("button", {
    name: "最新の記録を反映して先頭へ",
  });
  expect(requests[3].searchParams.get("mode")).toBe("check");
  fireEvent.click(refresh);
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "1ページ目" })
        .getAttribute("aria-current"),
    ).toBe("page"),
  );
  expect(requests[4].searchParams.has("since")).toBe(false);
  fireEvent.change(screen.getByLabelText("状態"), {
    target: { value: "missing" },
  });
  await waitFor(() =>
    expect(requests[5].searchParams.get("state")).toBe("missing"),
  );
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "am2302:humidity_percent" },
  });
  await screen.findByRole("heading", { name: "気温・湿度 / 湿度" });
  expect(requests[6].searchParams.get("metric")).toBe(
    "am2302:humidity_percent",
  );
  expect(requests[6].searchParams.get("state")).toBe("missing");
  expect(requests[6].searchParams.has("since")).toBe(false);
});

test("roof-01 measured history requests the probe first and labels enclosure metrics without changing their IDs", async () => {
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal("EventSource", Events);
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(new URL(url));
    return Response.json(full);
  });
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  await screen.findByLabelText("計測の集計");
  fireEvent.click(screen.getByRole("tab", { name: "実測" }));
  await screen.findByRole("heading", { name: "防水温度（屋外用） / 温度" });
  expect(requests.at(-1)?.searchParams.get("source")).toBe("measured");
  expect(requests.at(-1)?.searchParams.get("metric")).toBe(
    "ds18b20:temperature_c",
  );
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "am2302:temperature_c" },
  });
  await screen.findByRole("heading", { name: "Pi筐体内の温湿度 / 温度" });
  expect(requests.at(-1)?.searchParams.get("metric")).toBe(
    "am2302:temperature_c",
  );
  expect(
    screen.getByRole("option", { name: "Pi筐体内の温湿度 / 湿度" }),
  ).toBeTruthy();
});
