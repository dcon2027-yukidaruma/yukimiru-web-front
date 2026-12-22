import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { HistoryPage } from "../../app/history/history-page";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { readValue, sensors, sensorState } from "../../lib/dashboard";
import { createDemoDashboard, demoCalibration } from "../../lib/demo-dashboard";
import { calculateSnowDepth } from "../../lib/snow-depth";
import { fixture } from "../fixtures";

vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("sample readings have valid values for all seven sensors and a configured snow depth", () => {
  const data = createDemoDashboard(new Date("2026-12-22T00:00:00Z"));
  expect(data.history).toHaveLength(49);
  expect(data.latest).toBe(data.history.at(-1));
  expect(calculateSnowDepth(data, demoCalibration, false).depthCm).toBe(48);
  for (const sensor of sensors) {
    expect(sensorState(data, sensor.id)).toBe("ok");
    for (const metric of sensor.metrics) {
      expect(
        data.history.every(
          (sample) => readValue(sample, sensor.id, metric.key) !== null,
        ),
      ).toBe(true);
    }
  }
});

test("demo shows calibrated snow and history without measurement API requests, then allows replay", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi.fn(async () => Response.json(fixture));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
  expect(await screen.findByText("48 cm")).toBeTruthy();
  expect(screen.getByText("除雪推奨", { exact: true })).toBeTruthy();
  expect(screen.getAllByText("正常", { exact: true })).toHaveLength(7);
  expect(screen.queryByText(/未校正|状況を再現しています/)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  rerender(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hx711_10kg:counts" },
  });
  const table = within(screen.getByRole("table"));
  expect(table.getAllByText("正常", { exact: true })).toHaveLength(25);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("表示データ"), {
    target: { value: "replay" },
  });
  expect(fetch).toHaveBeenCalled();
  expect(sessionStorage.getItem("yukimiru-replay-mode")).toBe("1");
  fireEvent.change(screen.getByLabelText("表示データ"), {
    target: { value: "demo" },
  });
  expect(screen.getByRole("table")).toBeTruthy();
});
