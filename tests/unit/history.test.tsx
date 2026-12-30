import {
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
import { formatHistoryTime, historyRecords } from "../../lib/history";
import { emptyDashboard, fixture } from "../fixtures";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("orders and validates records, preserving sensor failures and calibration status", () => {
  const records = historyRecords(
    fixture.history,
    "am2302",
    "temperature_c",
    "",
    "",
  );
  expect(records.map(({ value, state }) => [value, state])).toEqual([
    [-40, "ok"],
    [null, "read_error"],
    [0, "ok"],
    [80, "ok"],
  ]);
  const make = (
    reading: Sample["readings"]["am2302"] | undefined,
    date = fixture.latest!.observed_at,
  ): Sample => ({
    ...fixture.latest!,
    observed_at: date,
    readings: reading ? { am2302: reading } : {},
  });
  const mixed = [
    make(undefined),
    make({ status: "missing" }),
    make({ status: "disconnected", error: "配線なし" }),
    make({ status: "not_connected" }),
    make({ status: "miswired", error: "配線エラー" }),
    make({ status: "ok", values: { temperature_c: 100 } }),
    make({ status: "uncalibrated", values: { temperature_c: 21 } }),
    make(
      { status: "ok", values: { temperature_c: 0 } },
      "2026-12-20T14:59:59Z",
    ),
    make(
      { status: "ok", values: { temperature_c: 1 } },
      "2026-12-20T15:00:00Z",
    ),
  ];
  expect(
    historyRecords(
      mixed,
      "am2302",
      "temperature_c",
      "2026-12-21",
      "2026-12-21",
    ).map((record) => record.state),
  ).toEqual([
    "ok",
    "missing",
    "missing",
    "not_connected",
    "not_connected",
    "read_error",
    "missing",
    "uncalibrated",
  ]);
  expect(
    historyRecords(mixed, "am2302", "temperature_c", "", "2026-12-20"),
  ).toHaveLength(1);
  expect(
    historyRecords(fixture.history, "hx711_10kg", "counts", "", "")[0].state,
  ).toBe("uncalibrated");
  expect(
    historyRecords(fixture.history, "ds18b20", "temperature_c", "", "")[0]
      .error,
  ).toBe("CRC error");
  expect(formatHistoryTime("2026-12-21T00:00:01Z")).toBe("2026/12/21 09:00:01");
});

test("renders chart and newest records with gap, date, status and metric filters", () => {
  const { container } = render(<History data={fixture} />);
  expect(screen.queryByText(/取得済み 4件/)).toBeNull();
  expect(screen.getByRole("img", { name: /計測値グラフ/ })).toBeTruthy();
  expect(
    container.querySelector(".plot-line")?.getAttribute("d")?.match(/L/g),
  ).toHaveLength(1);
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("row")).toHaveLength(5);
  expect(table.getAllByRole("row")[1].textContent).toContain("09:03:00");
  fireEvent.change(screen.getByLabelText("状態"), {
    target: { value: "read_error" },
  });
  expect(table.getAllByRole("row")).toHaveLength(2);
  expect(table.getByText("取得エラー")).toBeTruthy();
  expect(table.getByText("―")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "ds18b20:temperature_c" },
  });
  expect(screen.getByText("表示できる履歴がありません。")).toBeTruthy();
  expect(table.getAllByText("CRC error")).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("状態"), { target: { value: "all" } });
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "am2302:humidity_percent" },
  });
  expect(container.querySelector(".chart-axis.flat")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "開始日 指定なし" }));
  fireEvent.click(screen.getByRole("button", { name: "2026年12月22日火曜日" }));
  fireEvent.click(screen.getByRole("button", { name: "終了日 指定なし" }));
  fireEvent.click(screen.getByRole("button", { name: "2026年12月21日月曜日" }));
  expect(screen.getByRole("alert").textContent).toContain("開始日");
  expect(screen.queryByText("該当する記録がありません。")).toBeNull();
  expect(screen.queryByLabelText("計測の集計")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "期間を解除" }));
  expect(screen.getByRole("button", { name: "開始日 指定なし" })).toBeTruthy();
  expect(
    container.querySelector(".plot-dot")?.getAttribute("d")?.match(/M/g),
  ).toHaveLength(3);
});

test("paginates newest first and resets filters", () => {
  const samples = Array.from({ length: 30 }, (_, index) => ({
    ...fixture.latest!,
    observed_at: new Date(Date.UTC(2026, 11, 21, 0, index)).toISOString(),
  }));
  const { rerender } = render(
    <History data={{ ...fixture, history: samples }} />,
  );
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("row")).toHaveLength(26);
  expect(table.getAllByRole("row")[1].textContent).toContain("09:29:00");
  fireEvent.click(screen.getByRole("button", { name: "次へ" }));
  expect(table.getAllByRole("row")).toHaveLength(6);
  expect(screen.getByText("26–30 / 30件")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "次へ" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "前へ" }));
  expect(table.getAllByRole("row")).toHaveLength(26);
  expect(
    (screen.getByRole("button", { name: "前へ" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  rerender(<History data={emptyDashboard("measured")} />);
  expect(screen.getByText("該当する記録がありません。")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
});

test("dedicated history page loads through shared measurement source", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) =>
      url.pathname === "/api/v1/history"
        ? new Response(null, { status: 404 })
        : new Response(JSON.stringify({ ...fixture, stale: true })),
    ),
  );
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  const { container } = render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  expect(
    screen.getByRole("heading", { level: 1, name: "計測の履歴" }),
  ).toBeTruthy();
  expect(screen.getByText("データを読み込んでいます…")).toBeTruthy();
  expect(container.querySelector(".chart-visual .skeleton")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  expect(
    await screen.findByRole("heading", { name: "計測値の推移" }),
  ).toBeTruthy();
  expect(
    screen.getByText("最新データの取得状況を確認してください。"),
  ).toBeTruthy();
  expect(container.querySelector(".skeleton")).toBeNull();
  expect(screen.getByRole("table")).toBeTruthy();
});

test("legacy history keeps enclosure readings separate and preserves the default for other devices", () => {
  function historyFor(device_id: string) {
    const source = "measured" as const;
    const history = fixture.history.map((s) => ({ ...s, device_id, source }));
    return { ...fixture, device_id, source, latest: history[0], history };
  }
  const { unmount } = render(<History data={historyFor("roof-01")} />);
  const selected = () =>
    (screen.getByLabelText("グラフの項目") as HTMLSelectElement).value;
  expect(selected()).toBe("ds18b20:temperature_c");
  expect(screen.getByText("表示できる履歴がありません。")).toBeTruthy();
  unmount();
  render(<History data={historyFor("roof-02")} />);
  expect(selected()).toBe("am2302:temperature_c");
  expect(
    screen.getByRole("heading", { name: "気温・湿度 / 気温" }),
  ).toBeTruthy();
});
