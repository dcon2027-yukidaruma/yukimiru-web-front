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
import { readValue, demoSensors, sensorState } from "../../lib/dashboard";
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
  for (const sensor of demoSensors) {
    expect(sensorState(data, sensor.id, true)).toBe("ok");
    for (const metric of sensor.metrics) {
      expect(
        data.history.every(
          (sample) => readValue(sample, sensor.id, metric.key, true) !== null,
        ),
      ).toBe(true);
    }
  }
});

test("demo shows calibrated snow and history without measurement API requests, then allows replay", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi.fn(async (url: URL) =>
    url.pathname === "/api/v1/snow-removal/recommendation"
      ? new Response(null, { status: 503 })
      : Response.json(fixture),
  );
  const measurementRequests = () =>
    fetch.mock.calls.filter(([url]) =>
      ["/api/v1/dashboard", "/api/v1/history", "/api/v1/history/view"].includes(
        url.pathname,
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
  expect(await screen.findByText("48 cm")).toBeTruthy();
  expect(screen.getByText("除雪推奨", { exact: true })).toBeTruthy();
  expect(screen.getAllByText("正常", { exact: true })).toHaveLength(7);
  for (const [name, value] of [
    ["ロードセル（10kg用）", "4.8 kg"],
    ["ロードセル（5kg用）", "2.4 kg"],
  ]) {
    const card = screen.getByRole("heading", { name }).closest("article")!;
    expect(within(card).getByRole("definition").textContent).toBe(value);
    expect(within(card).getByText("荷重", { exact: true })).toBeTruthy();
  }
  expect(screen.queryByText("counts", { exact: true })).toBeNull();
  expect(screen.queryByText(/未校正|状況を再現しています/)).toBeNull();
  expect(measurementRequests()).toHaveLength(0);
  rerender(
    <MeasurementSourceProvider>
      <HistoryPage />
    </MeasurementSourceProvider>,
  );
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hx711_10kg:load_kg" },
  });
  const table = within(screen.getByRole("table"));
  expect(table.getAllByText("正常", { exact: true })).toHaveLength(25);
  expect(table.getByText("4.8", { exact: true })).toBeTruthy();
  expect(table.getByRole("columnheader", { name: /値.*kg/ })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hx711_5kg:load_kg" },
  });
  expect(table.getByText("2.4", { exact: true })).toBeTruthy();
  expect(table.getByRole("columnheader", { name: /値.*kg/ })).toBeTruthy();
  expect(measurementRequests()).toHaveLength(0);
  fireEvent.change(screen.getByLabelText("表示データ"), {
    target: { value: "replay" },
  });
  expect(measurementRequests().length).toBeGreaterThan(0);
  expect(sessionStorage.getItem("yukimiru-replay-mode")).toBe("1");
  fireEvent.change(screen.getByLabelText("表示データ"), {
    target: { value: "demo" },
  });
  expect(screen.getByRole("table")).toBeTruthy();
});
