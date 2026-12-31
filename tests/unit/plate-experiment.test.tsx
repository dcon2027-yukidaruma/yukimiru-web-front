import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlateExperiment } from "../../app/plate-forecast";
import type { WeatherForecast } from "../../lib/weather";
import { measuredLoadDashboard } from "../load-cell-fixture";

const now = "2026-12-31T05:00:00.000Z";
const data = measuredLoadDashboard(now, 8388607, 600);
const hours = Array.from({ length: 72 }, (_, i) => ({
  time: new Date(Date.parse(now) + (i + 1) * 3_600_000).toISOString(),
  snowfall_cm: 0,
  temperature_c: -5,
  weather_code: null,
  precipitation_probability_percent: null,
  wind_gust_m_s: null,
}));
const forecast: WeatherForecast = {
  provider: "Open-Meteo",
  source_url: "https://open-meteo.com/",
  location: "長岡",
  status: "fresh",
  days: [],
  fetched_at: now,
  hours: hours.slice(0, 24),
  later_hours: hours.slice(24),
};
const experiment = <PlateExperiment data={data} forecast={forecast} />;
const dry = "72時間以内に目安に達しない見込み";
const reached = "現在の換算値が目安以上";
const zero = "受け板のみ（counts）";
const loaded = "中央に載せた時（counts）";
const threshold = "試算の目安（kg）";
const submit = "暫定値で試算";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
});

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function calculate(loadedCounts = "1100") {
  fill(zero, "100");
  fill(loaded, loadedCounts);
  fill("基準荷重（kg）", "1.24");
  fill(threshold, "1");
  click(submit);
}

test("keeps the experiment in this session and allows editing and erasing it", () => {
  const view = render(experiment);
  calculate();
  expect(view.container.textContent).toContain(dry);
  expect(screen.queryByLabelText(zero)).toBeNull();
  expect(sessionStorage.length).toBeGreaterThan(0);
  expect(localStorage.length).toBe(0);
  view.unmount();

  const restored = render(experiment);
  expect(restored.container.textContent).toContain(dry);
  click("設定を変更");
  expect((screen.getByLabelText(loaded) as HTMLInputElement).value).toBe(
    "1100",
  );
  fill(threshold, "0.62");
  click(submit);
  expect(restored.container.textContent).toContain(reached);
  expect(restored.container.textContent).not.toContain(dry);
  click("設定を消去");
  expect(screen.getByLabelText(zero)).toBeTruthy();
  expect(sessionStorage.length).toBe(0);
  restored.unmount();
  render(experiment);
  expect(screen.getByRole("button", { name: submit })).toBeTruthy();
});

test("keeps invalid calibration editable and saves only the correction", () => {
  const { container } = render(experiment);
  calculate("100");
  expect(container.textContent).toContain("入力を確認");
  expect(sessionStorage.length).toBe(0);
  fill(loaded, "1100");
  click(submit);
  expect(container.textContent).toContain(dry);
  expect(container.textContent).not.toContain("入力を確認");
});

test("uses a manually checked empty plate and withholds negative results", () => {
  const { container } = render(experiment);
  fill("現在のゼロ点（counts・任意）", "601");
  calculate();
  expect(container.textContent).toContain("試算を保留");
  expect(container.textContent).toContain("ゼロ点を補正済み");
  click("設定を変更");
  fill("現在のゼロ点（counts・任意）", "600");
  click(submit);
  expect(container.textContent).toContain("0.00 kg");
  expect(container.textContent).toContain(dry);
});

test("replaces an old result with the hold reason and follows new readings", () => {
  const { container, rerender } = render(experiment);
  calculate();
  expect(container.textContent).toContain(dry);
  rerender(<PlateExperiment data={data} forecast={null} />);
  expect(container.textContent).toContain("試算を保留");
  expect(container.textContent).toContain("最新の気象予報を待っています。");
  expect(container.textContent).not.toContain(dry);

  rerender(
    <PlateExperiment data={{ ...data, stale: true }} forecast={forecast} />,
  );
  expect(container.textContent).toContain(
    "時刻が確かな直近の計測値を待っています。",
  );
  expect(container.textContent).not.toContain("最新の気象予報を待っています。");
  rerender(
    <PlateExperiment
      data={measuredLoadDashboard(now, 0, 1100)}
      forecast={forecast}
    />,
  );
  expect(container.textContent).toContain(reached);
  expect(container.textContent).not.toContain("試算を保留");
});
