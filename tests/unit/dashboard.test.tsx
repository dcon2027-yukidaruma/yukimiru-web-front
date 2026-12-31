import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import {
  fetchDashboard,
  formatSensorError,
  formatTime,
  formatValue,
  historyPoints,
  parseDashboard,
  readValue,
  sensorState,
} from "../../lib/dashboard";
import { storeLoadCellCalibration } from "../../lib/load-cell-calibration-storage";
import { emptyDashboard, fixture } from "../fixtures";
import { measuredLoadDashboard } from "../load-cell-fixture";

vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  close = vi.fn();

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  refresh(data = "refresh") {
    act(() => this.onmessage?.(new MessageEvent("message", { data })));
  }
}

const response = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

const renderDashboard = () => {
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  return render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
};

describe("payload and formatting", () => {
  test("explains water distance sensor errors without exposing raw diagnostics", () => {
    for (const [error, message] of [
      [
        "no complete SEN0598 frame received in 3 seconds",
        "センサーから正常な応答がありません。",
      ],
      [
        "SEN0598 frame header mismatch",
        "センサーから受信したデータに異常があります。",
      ],
      [
        "SEN0598 checksum mismatch",
        "センサーから受信したデータに異常があります。",
      ],
      [
        "SEN0598 distance out of range (20–3000 mm)",
        "測定距離がセンサーの測定範囲外です。",
      ],
      ["UART disconnected", "センサーと通信できません。"],
      ["serial port unavailable", "センサーの計測値を取得できませんでした。"],
    ]) {
      expect(formatSensorError("uart", error)).toBe(message);
    }
    expect(formatSensorError("ds18b20", "CRC error")).toBe("CRC error");
  });

  test("validates selected mode and device, sample timestamps, values and state", () => {
    expect(parseDashboard(fixture, "roof-01", "simulation")).toBe(fixture);
    expect(
      parseDashboard(emptyDashboard("measured"), "roof-01", "measured").latest,
    ).toBeNull();
    for (const invalid of [
      null,
      { ...fixture, device_id: "other" },
      { ...fixture, source: "measured" },
      { ...fixture, latest: { ...fixture.latest, observed_at: "bad" } },
      {
        ...fixture,
        latest: {
          ...fixture.latest,
          readings: { am2302: { status: "ok", values: 1 } },
        },
      },
      { ...fixture, history: [{}] },
      { ...fixture, history: null },
      { ...fixture, candidates: [{}] },
      { ...fixture, stale: "true" },
      { ...fixture, sensor_states: { am2302: "bogus" } },
      {
        ...fixture,
        latest: {
          ...fixture.latest,
          readings: { am2302: { status: "ok", error: 3 } },
        },
      },
    ]) {
      expect(() => parseDashboard(invalid, "roof-01", "simulation")).toThrow(
        "データ形式",
      );
    }
  });
  test("numeric zero and signed boundaries remain data; invalid or failed values are missing", () => {
    expect(readValue(fixture.latest, "am2302", "humidity_percent")).toBe(0);
    expect(readValue(fixture.latest, "ads1115", "bend_2.volts")).toBe(-4.096);
    expect(readValue(fixture.latest, "unknown", "value")).toBeNull();
    expect(readValue(fixture.latest, "uart", "distance_mm")).toBeNull();
    expect(readValue(fixture.latest, "ads1115", "missing.volts")).toBeNull();
    expect(readValue(null, "am2302", "temperature_c")).toBeNull();
    expect(
      readValue(
        {
          ...fixture.latest!,
          readings: {
            am2302: { status: "ok", values: { temperature_c: 80.01 } },
          },
        },
        "am2302",
        "temperature_c",
      ),
    ).toBeNull();
    expect(
      readValue(
        {
          ...fixture.latest!,
          readings: {
            hx711_10kg: { status: "uncalibrated", values: { counts: 1 } },
          },
        },
        "hx711_10kg",
        "counts",
      ),
    ).toBe(1);
    expect(
      readValue(
        {
          ...fixture.latest!,
          readings: { hx711_10kg: { status: "ok", values: { counts: 0.5 } } },
        },
        "hx711_10kg",
        "counts",
      ),
    ).toBeNull();
    expect(formatValue(null)).toBe("―");
    expect(formatValue(-8388608, 0)).toBe("-8,388,608");
    expect(formatTime("2026-12-21T00:00:00Z")).toContain("9:00");
    expect(sensorState(fixture, "unknown")).toBe("missing");
    expect(sensorState(fixture, "hx711_10kg")).toBe("uncalibrated");
    expect(sensorState(fixture, "ds18b20")).toBe("read_error");
    expect(
      sensorState(
        {
          ...fixture,
          latest: {
            ...fixture.latest!,
            readings: { am2302: { status: "ok" } },
          },
        },
        "am2302",
      ),
    ).toBe("missing");
    expect(
      historyPoints(fixture.history, "am2302", "temperature_c").map(
        (point) => point.value,
      ),
    ).toEqual([-40, null, 0, 80]);
  });
  test("fetch rejects non-success responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 503 })),
    );
    await expect(
      fetchDashboard("simulation", new AbortController().signal),
    ).rejects.toThrow("503");
  });
});

describe("dashboard interactions", () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  test("production opens measured data; demo stays explicitly selectable", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        response(
          url.searchParams.get("source") === "measured"
            ? emptyDashboard("measured")
            : fixture,
        ),
      ),
    );
    renderDashboard();
    const sourceTabs = screen.getByRole("group", {
      name: "計測データの切り替え",
    });
    expect(within(sourceTabs).getAllByRole("tab")).toHaveLength(2);
    expect(screen.queryByText("データの種類")).toBeNull();
    expect(screen.queryByText("Raspberry Piの計測データ")).toBeNull();
    expect(
      within(sourceTabs)
        .getByRole("tab", { name: "実測" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    const readings = within(
      screen.getByRole("region", { name: "現在の計測値" }),
    );
    const status = readings.getByRole("status");
    expect(status.textContent).toBe("");
    expect(await readings.findByText(/まだ計測データがありません/)).toBe(
      status,
    );
    expect(status.getAttribute("aria-atomic")).toBe("true");
    const measuredStream = FakeEventSource.instances[0];
    expect(new URL(measuredStream.url).pathname).toBe("/api/v1/events");
    expect(new URL(measuredStream.url).searchParams.get("source")).toBe(
      "measured",
    );
    fireEvent.click(screen.getByRole("tab", { name: "デモ・再生" }));
    expect(await screen.findByText("CRC error")).toBeTruthy();
    expect(screen.queryByText("エミュレーターの観測値・再生データ")).toBeNull();
    expect(measuredStream.close).toHaveBeenCalledOnce();
    expect(
      new URL(FakeEventSource.instances[1].url).searchParams.get("source"),
    ).toBe("simulation");
  });
  test("renders calibrated and raw values and switches modes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        response(
          url.searchParams.get("source") === "measured"
            ? emptyDashboard("measured")
            : fixture,
        ),
      ),
    );
    renderDashboard();
    expect(await screen.findByText("CRC error")).toBeTruthy();
    expect(screen.queryByText("降雪が少ない仮定です。")).toBeNull();
    const navigation = within(
      screen.getByRole("navigation", { name: "サイト内の移動" }),
    );
    expect(navigation.getAllByRole("link")).toHaveLength(3);
    expect(
      navigation
        .getByRole("link", { name: "概要" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      navigation.getByRole("link", { name: "履歴" }).getAttribute("href"),
    ).toMatch(/^\/history\/?$/);
    expect(screen.queryByText(/選択日/)).toBeNull();
    expect(screen.queryByText("仮定の条件です。")).toBeNull();
    expect(screen.queryByText("仮定の予報シナリオ（デモ）")).toBeNull();
    expect(screen.queryByRole("heading", { name: "データの出典" })).toBeNull();
    expect(screen.queryByText("出典について")).toBeNull();
    expect(screen.queryByText("データ更新あり")).toBeNull();
    expect(screen.getByText("CRC error")).toBeTruthy();
    expect(screen.getByText("-8,388,608")).toBeTruthy();
    expect(screen.queryByText("積雪深の算出は未校正")).toBeNull();
    expect(screen.getByRole("heading", { name: "気温・湿度" })).toBeTruthy();
    expect(
      screen.queryByText(/AM2302|DS18B20|HC-SR04|HX711|SEN0598|ADS1115/),
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: "計測の履歴" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("img", { name: /計測値グラフ/ })).toBeNull();
    expect(screen.queryByText(/JST/)).toBeNull();
    expect(screen.queryByLabelText("テーマ")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "実測" }));
    expect(
      await screen.findByText(
        "まだ計測データがありません。Raspberry Piまたはエミュレーターからデータを送信してください。",
      ),
    ).toBeTruthy();
  });
  test("shows an out-of-range load and preserves a failed load cell's error", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    const observedAt = "2026-12-22T00:00:00.000Z";
    for (const sensorId of ["hx711_10kg", "hx711_5kg"] as const) {
      storeLoadCellCalibration(sensorId, {
        deviceId: "roof-01",
        sensorId,
        zeroCounts: 100_000,
        loadedCounts: 150_000,
        referenceKg: 2,
        calibratedAt: observedAt,
      });
    }
    const measured = measuredLoadDashboard(observedAt, 400_000, 150_000);
    measured.sensor_states.hx711_5kg = "read_error";
    measured.latest!.readings.hx711_5kg = {
      status: "read_error",
      error: "Converter unavailable",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        url.pathname === "/api/v1/dashboard"
          ? response(measured)
          : new Response(null, { status: 503 }),
      ),
    );
    renderDashboard();

    const sensors = screen.getByRole("region", { name: "現在の計測値" });
    const loadCell = (name: string) =>
      within(
        within(sensors).getByRole("heading", { name }).closest("article")!,
      );
    const ten = loadCell("ロードセル（10kg用）");
    expect(await ten.findByText("範囲外")).toBeTruthy();
    expect(ten.getByRole("definition").textContent).toBe("12 kg");
    expect(ten.getByText("定格範囲外の換算値です。")).toBeTruthy();

    const five = loadCell("ロードセル（5kg用）");
    expect(five.getByText("取得エラー")).toBeTruthy();
    expect(five.getByRole("definition").textContent).toBe("― kg");
    expect(five.getByText("Converter unavailable")).toBeTruthy();
    expect(five.queryByText("定格範囲外の換算値です。")).toBeNull();
  });
  test("retains previous observations on failure, recovers after retry", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(fixture))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response({ ...fixture, stale: true }));
    vi.stubGlobal("fetch", mock);
    renderDashboard();
    await screen.findByText("CRC error");
    FakeEventSource.instances[0].refresh();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(
      screen.getByText("前回取得したデータを表示しています。", {
        exact: false,
      }),
    ).toBeTruthy();
    expect(screen.getByText("-8,388,608")).toBeTruthy();
    FakeEventSource.instances[0].refresh();
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("更新なし・要確認")).toBeTruthy();
  });
  test("initial failure has retry guidance and recovers even with no legacy candidates", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(
          response({ ...fixture, candidates: [], history: [fixture.latest!] }),
        ),
    );
    const { container } = renderDashboard();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("データを読み込んでいます…")).toBeNull();
    expect(container.querySelector(".feature-shelf .skeleton")).toBeNull();
    FakeEventSource.instances[0].refresh();
    expect(await screen.findByText("CRC error")).toBeTruthy();
  });

  test("coalesces refresh notifications during an unfinished request and ignores closed streams", async () => {
    let finishInitial!: (value: Response) => void;
    const mock = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finishInitial = resolve;
        }),
      )
      .mockResolvedValueOnce(response({ ...fixture, stale: true }));
    vi.stubGlobal("fetch", mock);
    const { container, unmount } = renderDashboard();
    expect(screen.getByText("データを読み込んでいます…")).toBeTruthy();
    expect(container.querySelector(".feature-shelf .skeleton")).toBeTruthy();
    expect(container.querySelector(".sensor-grid .skeleton")).toBeTruthy();
    const stream = FakeEventSource.instances[0];
    stream.refresh("unrecognized");
    stream.refresh();
    stream.refresh();
    expect(mock).toHaveBeenCalledTimes(1);
    await act(async () => finishInitial(response(fixture)));
    expect(await screen.findByText("更新なし・要確認")).toBeTruthy();
    expect(screen.queryByText("データを読み込んでいます…")).toBeNull();
    expect(container.querySelector(".sensor-grid .skeleton")).toBeNull();
    expect(mock).toHaveBeenCalledTimes(2);
    unmount();
    stream.refresh();
    expect(stream.close).toHaveBeenCalledOnce();
    expect(mock).toHaveBeenCalledTimes(2);
  });

  test("polls while disconnected and stops polling after the stream recovers", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const mock = vi.fn(() => Promise.resolve(response(fixture)));
    vi.stubGlobal("fetch", mock);
    renderDashboard();
    await screen.findByText("CRC error");
    const stream = FakeEventSource.instances[0];
    await act(async () => stream.refresh());
    expect(mock).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(mock).toHaveBeenCalledTimes(2);
    act(() => stream.onerror?.());
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(mock).toHaveBeenCalledTimes(3);
    await act(async () => stream.refresh());
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(mock).toHaveBeenCalledTimes(4);
  });

  test.each([
    undefined,
    class {
      constructor() {
        throw new Error("unsupported");
      }
    },
  ])(
    "uses automatic polling when EventSource cannot start",
    async (eventSource) => {
      vi.stubGlobal("EventSource", eventSource);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const mock = vi.fn(() => Promise.resolve(response(fixture)));
      vi.stubGlobal("fetch", mock);
      renderDashboard();
      await screen.findByText("CRC error");
      await act(async () => vi.advanceTimersByTimeAsync(30_000));
      expect(mock).toHaveBeenCalledTimes(2);
    },
  );
});
