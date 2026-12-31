import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  History,
  LegacyHistoryPage as HistoryPage,
} from "../../app/history/history-page";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import type { Sample } from "../../lib/dashboard";
import { subscribeRealtime } from "../../lib/realtime";
import { fixture } from "../fixtures";

vi.mock("../../lib/realtime", () => ({ subscribeRealtime: vi.fn() }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const today = fixture.latest!;
const yesterday = { ...today, observed_at: "2026-12-20T00:00:00Z" };
const unavailable = () => new Response(null, { status: 503 });
const page = (...samples: Sample[]) =>
  Response.json({ latest: today, samples, next: null });

function renderHistory() {
  const requests: {
    url: URL;
    signal: AbortSignal;
    reply: (response: Response) => Promise<void>;
  }[] = [];
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("fetch", (url: URL, { signal }: { signal: AbortSignal }) => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    requests.push({
      url: new URL(url),
      signal,
      async reply(response) {
        await act(async () => resolve(response));
      },
    });
    return promise;
  });
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  const receive = vi.mocked(subscribeRealtime).mock.calls[0][4];
  return {
    requests,
    refresh() {
      act(() => receive("refresh"));
    },
    push(latest: Sample) {
      act(() => receive(JSON.stringify({ ...fixture, latest, history: [] })));
    },
  };
}

function selectEnd(day: number) {
  const trigger = screen.getByRole("button", { name: /^終了日 / });
  fireEvent.click(trigger);
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(`2026年12月${day}日`) }),
  );
  expect(document.activeElement).toBe(trigger);
}

function expectNoSummary() {
  expect(screen.queryByLabelText("計測の集計")).toBeNull();
  expect(screen.queryByRole("img", { name: /計測値グラフ/ })).toBeNull();
  expect(screen.queryByText("表示できる履歴がありません。")).toBeNull();
  expect(screen.queryByText("該当する記録がありません。")).toBeNull();
}

function expectCount(count: number) {
  const summary = within(screen.getByLabelText("計測の集計"));
  expect(summary.getByText("有効な計測値").textContent).toContain(`${count}件`);
}

test("keeps date and metric controls usable while waiting for the selected period", async () => {
  const { requests } = renderHistory();
  await requests[0].reply(page(today));
  expectCount(1);
  const metric = screen.getByLabelText("グラフの項目") as HTMLSelectElement;
  fireEvent.change(metric, { target: { value: "am2302:humidity_percent" } });
  selectEnd(20);
  expect(requests[1].url.searchParams.get("end")).toBe("2026-12-20");
  const chart = within(screen.getByRole("region", { name: "計測値の推移" }));
  expect(chart.getByRole("status").textContent).toContain("読み込んでいます");
  expectNoSummary();
  expect(document.querySelector(".chart-visual .skeleton")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  await requests[1].reply(page(yesterday));
  expectCount(1);
  expect(document.querySelector(".chart-visual .skeleton")).toBeNull();
  expect(screen.getByRole("table").textContent).toContain("2026/12/20");
  expect(screen.getByLabelText("グラフの項目")).toBe(metric);
  expect(metric.value).toBe("am2302:humidity_percent");
});

test("a failed period stays unknown even after a live update, a successful empty period shows zero", async () => {
  const { requests, push } = renderHistory();
  await requests[0].reply(page(today));
  selectEnd(20);
  await requests[1].reply(unavailable());
  push(yesterday);
  expect(screen.getByRole("alert").textContent).toContain("取得できません");
  expect(screen.queryByText(/前回取得/)).toBeNull();
  expectNoSummary();
  expect(document.querySelector(".chart-visual .skeleton")).toBeNull();
  selectEnd(19);
  expect(screen.queryByRole("alert")).toBeNull();
  expectNoSummary();
  await requests[2].reply(page());
  expectCount(0);
  expect(screen.getByText("該当する記録がありません。")).toBeTruthy();
});

test("a refresh failure keeps only a successful result from the same period", async () => {
  const { requests, refresh } = renderHistory();
  await requests[0].reply(page(today));
  selectEnd(20);
  await requests[1].reply(page(yesterday));
  refresh();
  await requests[2].reply(unavailable());
  expectCount(1);
  expect(screen.getByRole("alert").textContent).toContain("前回取得");
  selectEnd(19);
  expect(screen.queryByRole("alert")).toBeNull();
  expectNoSummary();
  await requests[3].reply(page());
  expectCount(0);
});

test("rapid changes including returning to the original period reject late successes and errors", async () => {
  const { requests } = renderHistory();
  await requests[0].reply(page(today));
  selectEnd(20);
  selectEnd(19);
  fireEvent.click(screen.getByRole("button", { name: "期間を解除" }));
  expect(requests[1].signal.aborted).toBe(true);
  expect(requests[2].signal.aborted).toBe(true);
  expectNoSummary();
  await requests[1].reply(page(yesterday));
  expectNoSummary();
  await requests[3].reply(page(today, yesterday));
  await requests[2].reply(unavailable());
  expectCount(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("live readings are buffered until the history response can be merged", async () => {
  const { requests, push } = renderHistory();
  push(today);
  expectNoSummary();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByText("データを読み込んでいます…")).toBeTruthy();
  await requests[0].reply(page(yesterday));
  expectCount(2);
});

test("an incomplete first page shows records and a chart skeleton until completion or error", () => {
  const history = Array.from({ length: 26 }, (_, index) => ({
    ...today,
    observed_at: new Date(Date.UTC(2026, 11, 21, 0, index)).toISOString(),
  }));
  const data = { ...fixture, history, history_pending: true };
  const { rerender } = render(<History data={data} />);
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("履歴を読み込んでいます…");
  expect(status.classList.contains("visually-hidden")).toBe(true);
  expect(screen.queryByText(/取得できた記録から表示しています/)).toBeNull();
  expect(screen.getByRole("table").textContent).toContain("2026/12/21");
  expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
  expectNoSummary();
  expect(document.querySelector(".chart-visual .skeleton")).toBeTruthy();
  rerender(<History data={{ ...data, history_pending: false }} />);
  expectCount(26);
  expect(screen.getByRole("img", { name: /計測値グラフ/ })).toBeTruthy();
  expect(document.querySelector(".chart-visual .skeleton")).toBeNull();
  rerender(<History data={data} />);
  fireEvent.change(screen.getByLabelText("状態"), {
    target: { value: "missing" },
  });
  rerender(<History data={data} error />);
  expect(screen.getByRole("status").textContent).toContain("取得できません");
  expect(screen.getByRole("status").classList.contains("visually-hidden")).toBe(
    false,
  );
  expectNoSummary();
  expect(document.querySelector(".chart-visual .skeleton")).toBeNull();
});
