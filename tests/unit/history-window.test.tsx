import { webcrypto } from "node:crypto";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { History } from "../../app/history/history-page";
import { fetchHistoryDashboard } from "../../lib/dashboard";
import worker from "../history/worker-entry.js";

import { atMinute, day, historyBucket } from "../history-window-fixture";
const load = () =>
  fetchHistoryDashboard("simulation", new AbortController().signal, day, day);
const olderLabel = "さらに古い記録を表示";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function historyStore(times: string[], largeFirst = false) {
  vi.stubGlobal("crypto", webcrypto);
  const bucket = historyBucket(times, largeFirst);
  const requests = vi.fn(async (url: URL) =>
    worker.fetch(new Request(url), { READINGS: bucket }),
  );
  vi.stubGlobal("fetch", requests);
  return requests;
}

test("exactly 1,000 samples don't expose a continuation into the previous day", async () => {
  const times = Array.from({ length: 1000 }, (_, index) => atMinute(index));
  const requests = historyStore(times);
  const result = await load();
  expect(result.history.map((row) => row.observed_at)).toEqual(times);
  expect(result.history_limited).toBe(false);
  expect(requests).toHaveBeenCalledTimes(10);
});

test("1,001 records one microsecond apart include the start of the day exactly once", async () => {
  const times = Array.from(
    { length: 1001 },
    (_, index) => `${day}T00:00:00.${String(index).padStart(6, "0")}+09:00`,
  );
  historyStore(times);
  const result = await load();
  expect(result.history.map((row) => row.observed_at)).toEqual(times);
  expect(result.history_limited).toBe(false);
});

test("the chart, summary and list contain all 1,440 readings even after a short R2 page", async () => {
  const times = Array.from({ length: 1440 }, (_, index) => atMinute(index));
  const requests = historyStore(times, true);
  const result = await load();
  expect(result.history.map((row) => row.observed_at)).toEqual(times);
  expect(requests).toHaveBeenCalledTimes(16);
  const { container } = render(<History data={result} />);
  expect(screen.queryByRole("button", { name: olderLabel })).toBeNull();
  expect(screen.queryByText(/グラフと集計の対象は/)).toBeNull();
  expect(
    container.querySelector(".plot-dot")?.getAttribute("d")?.match(/M/g),
  ).toHaveLength(1440);
  expect(screen.getByLabelText("計測の集計").textContent).toContain(
    "有効な計測値1440件",
  );
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("row")[1].textContent).toContain("23:59:00");
  expect(screen.getByText("1–25 / 1440件")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "58ページ目" }));
  expect(table.getAllByRole("row").at(-1)!.textContent).toContain("00:00:00");
  expect(screen.getByText("1426–1440 / 1440件")).toBeTruthy();
});

test.each([
  "before=2026-12-20T14:59:59Z",
  "before=2026-12-21T15:00:00Z",
  "before=2026-02-31T00:00:00Z",
  "before=bad",
  "limit=0",
  "limit=101",
])("rejects invalid boundary or size %s", async (query) => {
  const list = vi.fn();
  const response = await worker.fetch(
    new Request(
      `https://api.yukimiru.iy0306.com/api/v1/history?start=${day}&end=${day}&${query}`,
    ),
    { READINGS: { list } },
  );
  expect(response.status).toBe(400);
  expect(list).not.toHaveBeenCalled();
});
