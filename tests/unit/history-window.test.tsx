import { webcrypto } from "node:crypto";
import {
  act,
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
import { fixture } from "../fixtures";

import { atMinute, day, historyBucket } from "../history-window-fixture";
const load = (before?: string) =>
  fetchHistoryDashboard("simulation", new AbortController().signal, day, day, {
    before,
  });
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
  const recent = await load();
  expect(recent.history).toHaveLength(1000);
  expect(recent.history_limited).toBe(true);
  render(<History data={recent} />);
  expect(screen.getByRole("status").textContent).toContain(
    "00:00:00.000001〜2026/12/21 00:00:00.001",
  );
  const older = await load(recent.history[0].observed_at);
  expect(older.history_limited).toBe(false);
  expect(
    [...older.history, ...recent.history].map((row) => row.observed_at),
  ).toEqual(times);
});

test("the chart, summary and list move together through a 1,440-minute day, even after a short R2 page", async () => {
  const times = Array.from({ length: 1440 }, (_, index) => atMinute(index));
  const requests = historyStore(times, true);
  const recent = await load();
  expect(recent.history).toHaveLength(1000);
  expect(requests.mock.calls.at(-1)![0].searchParams.get("limit")).toBe("99");
  const { container } = render(<History data={recent} />);
  for (const label of ["開始日", "終了日"]) {
    fireEvent.click(screen.getByRole("button", { name: label + " 指定なし" }));
    fireEvent.click(
      screen.getByRole("button", { name: "2026年12月21日月曜日" }),
    );
  }
  expect(screen.getByRole("status").textContent).toContain(
    "07:20:00〜2026/12/21 23:59:00（日本時間）の1,000件",
  );
  fireEvent.click(screen.getByRole("button", { name: "40ページ目" }));
  fireEvent.click(screen.getByRole("button", { name: olderLabel }));
  expect(screen.getByRole("status").textContent).toContain("読み込んでいます");
  const back = await screen.findByRole("button", {
    name: "期間内の最新の記録に戻る",
  });
  const lastRequest = requests.mock.calls.at(-1)![0];
  expect(lastRequest.searchParams.get("before")).toBe(atMinute(440));
  expect(lastRequest.searchParams.get("start")).toBe(day);
  expect(lastRequest.searchParams.get("end")).toBe(day);
  expect(screen.queryByRole("button", { name: olderLabel })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain(
    "00:00:00〜2026/12/21 07:19:00（日本時間）の440件",
  );
  expect(container.querySelectorAll(".plot-dot")).toHaveLength(440);
  expect(screen.getByLabelText("計測の集計").textContent).toContain(
    "有効な計測値440件",
  );
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("row")[1].textContent).toContain("07:19:00");
  fireEvent.click(screen.getByRole("button", { name: "18ページ目" }));
  expect(table.getAllByRole("row").at(-1)!.textContent).toContain("00:00:00");
  fireEvent.click(back);
  expect(table.getAllByRole("row")[1].textContent).toContain("23:59:00");
  expect(screen.getByText("1–25 / 1000件")).toBeTruthy();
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

test("continuation errors keep the displayed window and allow retry without falling back to the dashboard", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({
        samples: [fixture.latest],
        next: null,
        latest: fixture.latest,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ samples: [], next: null, latest: fixture.latest }),
    );
  vi.stubGlobal("fetch", fetchMock);
  render(<History data={{ ...fixture, history_limited: true }} />);
  const next = screen.getByRole("button", { name: olderLabel });
  for (let attempt = 1; attempt <= 2; attempt++) {
    fireEvent.click(next);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "古い記録を取得できません",
    );
    expect(fetchMock).toHaveBeenCalledTimes(attempt);
    expect(screen.getByText("1–4 / 4件")).toBeTruthy();
  }
  fireEvent.click(next);
  expect(await screen.findByText(/これより古い記録はありません/)).toBeTruthy();
  expect(screen.getByText("1–4 / 4件")).toBeTruthy();
});

test("a period change aborts the active continuation and ignores a late result", async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetchMock = vi.fn<typeof fetch>(() => promise);
  vi.stubGlobal("fetch", fetchMock);
  render(<History data={{ ...fixture, history_limited: true }} />);
  fireEvent.click(screen.getByRole("button", { name: olderLabel }));
  fireEvent.click(screen.getByRole("button", { name: "開始日 指定なし" }));
  fireEvent.click(screen.getByRole("button", { name: "2026年12月21日月曜日" }));
  expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () =>
    resolve(
      Response.json({
        samples: [{ ...fixture.latest!, observed_at: atMinute(0) }],
        next: null,
        latest: fixture.latest,
      }),
    ),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("1–4 / 4件")).toBeTruthy();
});
