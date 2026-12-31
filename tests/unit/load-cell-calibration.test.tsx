import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { History, HistoryPage } from "../../app/history/history-page";
import { LoadCellCalibrationSettings } from "../../app/load-cell-settings";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { deviceId } from "../../lib/dashboard";
import {
  currentLoadCellReading,
  emptyLoadCellCalibrations,
  loadKg,
  parseLoadCellCalibration,
  type LoadCellCalibration,
} from "../../lib/load-cell-calibration";
import { storeLoadCellCalibration } from "../../lib/load-cell-calibration-storage";
import { fixture } from "../fixtures";
import { measuredLoadDashboard } from "../load-cell-fixture";

vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));
const first = "2026-12-22T00:00:00Z";
const second = "2026-12-22T00:01:00Z";
const settings: LoadCellCalibration = {
  deviceId,
  sensorId: "hx711_10kg",
  zeroCounts: 100000,
  loadedCounts: 150000,
  referenceKg: 2,
  calibratedAt: "2026-12-22T00:00:00.000Z",
};
const secondSettings: LoadCellCalibration = {
  ...settings,
  sensorId: "hx711_5kg",
  zeroCounts: 200000,
  loadedCounts: 150000,
  referenceKg: 1,
};

class Events {
  static current: Events;
  onmessage?: (event: { data: string }) => void;
  constructor() {
    Events.current = this;
  }
  close() {}
  refresh() {
    act(() => this.onmessage?.({ data: "refresh" }));
  }
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("validates independent two-point calibrations and converts both signal directions", () => {
  expect(parseLoadCellCalibration(settings)).toEqual(settings);
  expect(loadKg(100000, settings)).toBe(0);
  expect(loadKg(200000, settings)).toBe(4);
  expect(loadKg(125000, secondSettings)).toBe(1.5);
  expect(loadKg(225000, secondSettings)).toBe(-0.5);
  expect(loadKg(null, settings)).toBeNull();
  expect(loadKg(1.5, settings)).toBeNull();
  for (const invalid of [
    null,
    { ...settings, sensorId: "uart" },
    { ...settings, deviceId: "" },
    { ...settings, referenceKg: 0 },
    { ...settings, referenceKg: 11 },
    { ...settings, zeroCounts: -8388608 },
    { ...settings, loadedCounts: 8388607 },
    { ...settings, loadedCounts: 100000 },
    { ...settings, calibratedAt: "invalid" },
  ]) {
    expect(parseLoadCellCalibration(invalid)).toBeNull();
  }
});

test("captures only fresh, valid measured counts from the configured device", () => {
  const data = measuredLoadDashboard(first, 100000, 200000);
  expect(currentLoadCellReading(data, "hx711_10kg", false, second)).toEqual({
    counts: 100000,
    observedAt: first,
  });
  expect(
    currentLoadCellReading(fixture, "hx711_10kg", false, second),
  ).toBeNull();
  expect(currentLoadCellReading(data, "hx711_10kg", true, second)).toBeNull();
  expect(
    currentLoadCellReading(
      { ...data, stale: true },
      "hx711_10kg",
      false,
      second,
    ),
  ).toBeNull();
  expect(
    currentLoadCellReading(data, "hx711_10kg", false, "2026-12-22T00:11:00Z"),
  ).toBeNull();
  expect(
    currentLoadCellReading(data, "hx711_10kg", false, "2026-12-21T23:59:00Z"),
  ).toBeNull();
  expect(
    currentLoadCellReading(
      measuredLoadDashboard(first, 8388607, 200000),
      "hx711_10kg",
      false,
      second,
    ),
  ).toBeNull();
});

test("settings capture newer loaded readings, validate and persist both cells independently", async () => {
  vi.setSystemTime(new Date(second));
  vi.stubGlobal("EventSource", Events);
  vi.stubGlobal("RTCPeerConnection", undefined);
  let data = measuredLoadDashboard(first, 100000, 200000);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(data)),
  );
  const { unmount } = render(<LoadCellCalibrationSettings />);
  const ten = within(
    screen.getByRole("region", { name: "ロードセル（10kg用）" }),
  );
  const five = within(
    screen.getByRole("region", { name: "ロードセル（5kg用）" }),
  );
  const zero = ten.getByLabelText("無荷重時の値（counts）") as HTMLInputElement;
  const weight = ten.getByLabelText("重りの質量（kg）") as HTMLInputElement;
  const loaded = ten.getByLabelText("荷重時の値（counts）") as HTMLInputElement;
  const captureZero = ten.getByRole("button", { name: "無荷重時の値を取得" });
  const captureLoaded = ten.getByRole("button", {
    name: "荷重時の値を取得",
  }) as HTMLButtonElement;
  await ten.findByText("100,000 counts");
  fireEvent.click(captureZero);
  expect(zero.value).toBe("100000");
  expect(captureLoaded.disabled).toBe(true);
  fireEvent.change(zero, { target: { value: "100001" } });
  expect(captureLoaded.disabled).toBe(false);
  fireEvent.click(captureLoaded);
  expect(loaded.value).toBe("100000");
  fireEvent.click(captureZero);
  expect(zero.value).toBe("100000");
  expect(loaded.value).toBe("");
  expect(captureLoaded.disabled).toBe(true);
  data = measuredLoadDashboard(second, 150000, 150000);
  Events.current.refresh();
  await ten.findByText("150,000 counts");
  fireEvent.click(captureLoaded);
  expect(loaded.value).toBe("150000");
  fireEvent.change(weight, { target: { value: "11" } });
  fireEvent.click(ten.getByRole("button", { name: "校正を保存" }));
  expect(ten.getByRole("alert").textContent).toContain("10kg以下");
  expect(document.activeElement).toBe(weight);
  expect(weight.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(weight, { target: { value: "2" } });
  expect(ten.queryByRole("alert")).toBeNull();
  fireEvent.click(ten.getByRole("button", { name: "校正を保存" }));
  expect(ten.getByText("設定済み")).toBeTruthy();
  expect(five.getByText("未設定")).toBeTruthy();
  fireEvent.change(five.getByLabelText("無荷重時の値（counts）"), {
    target: { value: "200000" },
  });
  fireEvent.change(five.getByLabelText("荷重時の値（counts）"), {
    target: { value: "150000" },
  });
  fireEvent.change(five.getByLabelText("重りの質量（kg）"), {
    target: { value: "1" },
  });
  fireEvent.click(five.getByRole("button", { name: "校正を保存" }));
  expect(five.getByText("設定済み")).toBeTruthy();
  unmount();
  render(<LoadCellCalibrationSettings />);
  const saved = within(
    screen.getByRole("region", { name: "ロードセル（10kg用）" }),
  );
  const savedZero = saved.getByLabelText(
    "無荷重時の値（counts）",
  ) as HTMLInputElement;
  expect(savedZero.value).toBe("100000");
  fireEvent.click(saved.getByRole("button", { name: "校正を削除" }));
  fireEvent.click(screen.getByRole("button", { name: "削除する" }));
  expect(saved.getByText("未設定")).toBeTruthy();
  expect(savedZero.value).toBe("");
  expect(document.activeElement).toBe(savedZero);
  expect(
    within(
      screen.getByRole("region", { name: "ロードセル（5kg用）" }),
    ).getByText("設定済み"),
  ).toBeTruthy();
});

test("dashboard converts measured loads and keeps replay counts independent", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("RTCPeerConnection", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) =>
      Response.json(
        url.searchParams.get("source") === "measured"
          ? measuredLoadDashboard(second, 200000, 125000)
          : fixture,
      ),
    ),
  );
  storeLoadCellCalibration("hx711_10kg", settings);
  storeLoadCellCalibration("hx711_5kg", secondSettings);
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
  await screen.findByText("4", { exact: true });
  for (const [name, value] of [
    ["ロードセル（10kg用）", "4 kg"],
    ["ロードセル（5kg用）", "1.5 kg"],
  ]) {
    const cell = within(
      screen.getByRole("heading", { name }).closest("article")!,
    );
    expect(cell.getByText("正常", { exact: true })).toBeTruthy();
    expect(cell.getByRole("definition").textContent).toBe(value);
  }
  expect(screen.getByText(/判定する基準は設定されていません/)).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "デモ・再生" }));
  expect(await screen.findByText("-8,388,608", { exact: true })).toBeTruthy();
});

test("legacy measured history uses the current calibration for chart and records", () => {
  const before = measuredLoadDashboard(first, 150000, 200000);
  const data = measuredLoadDashboard(second, 200000, 150000, before.history);
  render(
    <History
      data={data}
      loadCalibrations={{ ...emptyLoadCellCalibrations, hx711_10kg: settings }}
    />,
  );
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hx711_10kg:counts" },
  });
  expect(
    screen.getByRole("heading", { name: "ロードセル（10kg用） / 荷重" }),
  ).toBeTruthy();
  const table = within(screen.getByRole("table"));
  expect(table.getByRole("columnheader", { name: /値.*kg/ })).toBeTruthy();
  expect(table.getByRole("cell", { name: "4" })).toBeTruthy();
  expect(table.getByRole("cell", { name: "2" })).toBeTruthy();
  expect(table.getAllByText("正常", { exact: true })).toHaveLength(2);
});

test("bounded history queries raw counts and maps calibrated status filters", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("RTCPeerConnection", undefined);
  storeLoadCellCalibration("hx711_10kg", settings);
  const request = vi.fn(async (_url: URL) =>
    Response.json({
      revision: "1",
      step: 60,
      anchor: second,
      latest_at: second,
      server_time: second,
      reset: true,
      buckets: [
        {
          start: Date.parse(first) / 1000,
          count: 2,
          valid: 2,
          states: { uncalibrated: 2 },
          points: [
            { date: first, value: 150000 },
            { date: second, value: 200000 },
          ],
        },
      ],
      records: [{ date: second, value: 200000, state: "uncalibrated" }],
      page: 0,
    }),
  );
  vi.stubGlobal("fetch", request);
  render(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hx711_10kg:counts" },
  });
  await waitFor(() =>
    expect(request.mock.calls.at(-1)?.[0].searchParams.get("metric")).toBe(
      "hx711_10kg:counts",
    ),
  );
  const table = within(await screen.findByRole("table"));
  expect(table.getByRole("columnheader", { name: /値.*kg/ })).toBeTruthy();
  expect(table.getByRole("cell", { name: "4" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("状態"), { target: { value: "ok" } });
  await waitFor(() =>
    expect(request.mock.calls.at(-1)?.[0].searchParams.get("state")).toBe(
      "uncalibrated",
    ),
  );
});
