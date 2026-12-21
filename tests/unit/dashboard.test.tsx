import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import {
  fetchDashboard,
  formatTime,
  formatValue,
  historyPoints,
  parseDashboard,
  readValue,
  sensorState,
} from "../../lib/dashboard";
import { emptyDashboard, fixture } from "../fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const response = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

describe("payload and formatting", () => {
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
    render(<DashboardPage />);
    expect(
      screen.getByRole("tab", { name: "実測" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(await screen.findByText(/まだ計測データがありません/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "デモ・再生" }));
    expect(await screen.findByText("降雪が少ない仮定です。")).toBeTruthy();
  });
  test("renders calibrated and raw values, history, candidate reasons, mode switch and themes", async () => {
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
    render(<DashboardPage />);
    expect(await screen.findByText("降雪が少ない仮定です。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /2026-12-22/ }));
    expect(screen.getByText("必要な情報がありません。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /2026-12-21/ }));
    expect(screen.getByText("降雪が少ない仮定です。")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "計測値" }));
    expect(
      screen.getByRole("link", { name: "計測値" }).getAttribute("aria-current"),
    ).toBe("location");
    expect(screen.getByText("仮定の予報シナリオ（デモ）")).toBeTruthy();
    expect(screen.getByText("CRC error")).toBeTruthy();
    expect(screen.getByText("-8,388,608")).toBeTruthy();
    expect(screen.getByRole("img")).toBeTruthy();
    fireEvent.click(screen.getByText("記録の一覧を見る（4件）"));
    expect(within(screen.getByRole("table")).getByText("-40")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("グラフの項目"), {
      target: { value: "ds18b20:temperature_c" },
    });
    expect(screen.getByText("表示できる履歴がありません。")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("テーマ"), {
      target: { value: "dark" },
    });
    expect((screen.getByLabelText("テーマ") as HTMLSelectElement).value).toBe(
      "dark",
    );
    fireEvent.click(screen.getByRole("tab", { name: "実測" }));
    expect(
      await screen.findByText(
        "まだ計測データがありません。Raspberry Piまたはエミュレーターからデータを送信してください。",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("新しい計測がないため、判定できません。"),
    ).toBeTruthy();
  });
  test("retains previous observations on failure, recovers after retry", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(fixture))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response({ ...fixture, stale: true }));
    vi.stubGlobal("fetch", mock);
    render(<DashboardPage />);
    await screen.findByText("降雪が少ない仮定です。");
    fireEvent.click(screen.getByRole("button", { name: "更新する" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(
      screen.getByText("前回取得したデータを表示しています。", {
        exact: false,
      }),
    ).toBeTruthy();
    expect(screen.getByText("-8,388,608")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "更新する" }));
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("更新なし・要確認")).toBeTruthy();
  });
  test("initial failure has retry guidance; an empty candidate list is explicit", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(
          response({ ...fixture, candidates: [], history: [fixture.latest!] }),
        ),
    );
    render(<DashboardPage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "更新する" }));
    expect(await screen.findByText("候補日の情報がありません。")).toBeTruthy();
  });
});
