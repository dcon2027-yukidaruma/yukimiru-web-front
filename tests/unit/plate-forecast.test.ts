import { expect, test } from "vitest";
import { plateForecast, validProfile } from "../../lib/plate-forecast";
import { plateArrival } from "../../lib/plate-arrival";
import type { WeatherForecast } from "../../lib/weather";
import type { Dashboard } from "../../lib/dashboard";
import { emptyDashboard } from "../fixtures";

const hour = 3_600_000;
const anchor = Date.parse("2026-12-31T14:00:00+09:00");
const profile = { zeroCounts: 100, loadedCounts: 1100, referenceKg: 1.24 };
const iso = (ms: number) => new Date(ms).toISOString();

function measured(counts = 600, at = anchor): Dashboard {
  return {
    ...emptyDashboard("measured"),
    stale: false,
    sensor_states: { hx711_5kg: "uncalibrated" },
    latest: {
      device_id: "roof-01",
      source: "measured",
      observed_at: iso(at),
      readings: {
        hx711_5kg: { status: "ok", values: { counts } },
        hx711_10kg: { status: "ok", values: { counts: 8388607 } },
        am2302: { status: "read_error" },
      },
    },
  };
}

function weather(): WeatherForecast {
  const hours = Array.from({ length: 73 }, (_, i) => ({
    time: iso(anchor + (i + 1) * hour),
    snowfall_cm: i === 0 ? 50 : 0.5,
    temperature_c: -5,
    weather_code: null,
    precipitation_probability_percent: null,
    wind_gust_m_s: null,
  }));
  return {
    provider: "Open-Meteo",
    source_url: "https://open-meteo.com/",
    location: "長岡",
    status: "fresh",
    days: [],
    fetched_at: iso(anchor),
    hours: hours.slice(0, 24),
    later_hours: hours.slice(24),
  };
}

const run = (
  data: Dashboard | null = measured(),
  forecast: WeatherForecast | null = weather(),
  now = anchor,
  threshold = 1,
) => plateForecast(data, forecast, now, profile, threshold);

test("an independent empty reading changes only the offset, never the slope", () => {
  const shifted = { ...profile, tareCounts: 0 };
  const at = (v: number) =>
    plateForecast(measured(v), weather(), anchor, shifted, 1);
  expect(at(0).massKg).toBe(0);
  expect(at(500).massKg).toBeCloseTo(0.62);
  expect(at(1000).prediction?.reachedHour).toBe(0);
  expect(at(-1).prediction).toBeNull();
  expect(at(1001).prediction).toBeNull();
  for (const tareCounts of [NaN, 8388607, 3.5]) {
    expect(validProfile({ ...profile, tareCounts })).toBe(false);
  }
});

test("uses only the 5 kg reading and the next 72 complete hours across midnight", () => {
  const result = run(measured(), weather(), anchor + 1);
  expect(result).toEqual({
    reason: "",
    massKg: 0.62,
    prediction: {
      start: anchor + hour,
      end: anchor + 73 * hour,
      snowfallCm: 36,
      ...plateArrival(
        0.62,
        1,
        Array(72).fill({ snowfall_cm: 0.5, temperature_c: -5 }),
      ),
    },
  });
  const exact = run().prediction!;
  expect(exact.start).toBe(anchor);
  expect(exact.end).toBe(anchor + 72 * hour);
  expect(exact.snowfallCm).toBe(85.5);
  expect(exact.reachedHour).toBe(1);
});

test("preserves negative slopes, zero, and out-of-range estimates without extrapolation", () => {
  const negative = { ...profile, loadedCounts: -900 };
  for (const [counts, kg] of [
    [100, 0],
    [-400, 0.62],
    [-900, 1.24],
  ]) {
    const result = plateForecast(
      measured(counts),
      weather(),
      anchor,
      negative,
      1,
    );
    expect(result.massKg).toBe(kg);
    expect(result.reason).toBe("");
  }
  expect(
    run(measured(1100), weather(), anchor, 1.24).prediction?.reachedHour,
  ).toBe(0);
  for (const counts of [99, 1101]) {
    const result = run(measured(counts));
    expect(result.massKg).toBeCloseTo((counts - 100) * 0.00124, 10);
    expect(result.prediction).toBeNull();
    expect(result.reason).not.toBe("");
  }
});

test("rejects clipping, non-integers, equal reference points and invalid limits", () => {
  expect(validProfile({ ...profile, referenceKg: 5 })).toBe(true);
  for (const p of [
    { ...profile, zeroCounts: 1100 },
    { ...profile, zeroCounts: -8388608 },
    { ...profile, loadedCounts: 8388607 },
    { ...profile, loadedCounts: 1.1 },
    ...[0, 5.1, NaN, Infinity].map((referenceKg) => ({
      ...profile,
      referenceKg,
    })),
  ]) {
    expect(validProfile(p)).toBe(false);
    expect(
      plateForecast(measured(), weather(), anchor, p, 1).massKg,
    ).toBeNull();
  }
  for (const threshold of [0.009, 1.241, NaN]) {
    expect(run(measured(), weather(), anchor, threshold).prediction).toBeNull();
  }
  expect(run(measured(), weather(), anchor, 0.01).prediction?.reachedHour).toBe(
    0,
  );
});

test("refuses unrelated, simulated, stale, future, missing and faulty readings", () => {
  const d = measured();
  const other: Dashboard[] = [
    { ...d, device_id: "roof-02" },
    { ...d, source: "simulation" },
    { ...d, latest: { ...d.latest!, device_id: "roof-02" } },
    { ...d, latest: { ...d.latest!, source: "simulation" } },
    { ...d, latest: null },
    { ...d, stale: true },
    { ...d, sensor_states: { hx711_5kg: "read_error" } },
    { ...d, latest: { ...d.latest!, readings: {} } },
    {
      ...d,
      latest: {
        ...d.latest!,
        readings: {
          hx711_5kg: { status: "read_error", values: { counts: 600 } },
        },
      },
    },
    measured(600, anchor + 1),
    measured(600, anchor - 112501),
    ...[-8388608, 8388607, NaN, 1.5].map((v) => measured(v)),
  ];
  for (const bad of [null, ...other]) {
    expect(run(bad)).toMatchObject({ massKg: null, prediction: null });
  }
  expect(run(d, weather(), NaN).massKg).toBeNull();
  expect(run(measured(600, anchor - 112500)).reason).toBe("");
});

test("requires fresh weather captured within six hours and a complete ordered forecast", () => {
  const d = measured(),
    f = weather();
  const all = [...f.hours!, ...f.later_hours!];
  const broken: WeatherForecast[] = [
    { ...f, status: "stale" },
    { ...f, fetched_at: null },
    { ...f, fetched_at: iso(anchor + 1) },
    { ...f, fetched_at: iso(anchor - 6 * hour - 1) },
    { ...f, fetched_at: "2026-02-30T00:00:00Z" },
    { ...f, hours: undefined },
    { ...f, later_hours: undefined },
    { ...f, later_hours: all.slice(23) },
    { ...f, later_hours: all.slice(25) },
    { ...f, hours: [all[1], all[0], ...all.slice(2, 24)] },
    ...[
      { time: iso(anchor - hour) },
      { time: iso(anchor + 1) },
      { temperature_c: null },
      { snowfall_cm: null },
      { temperature_c: 101 },
      { snowfall_cm: -1 },
    ].map((change) => ({
      ...f,
      hours: [{ ...all[0], ...change }, ...all.slice(1, 24)],
    })),
  ];
  for (const bad of [null, ...broken]) {
    const result = run(d, bad);
    expect(result).toMatchObject({ massKg: 0.62, prediction: null });
    expect(result.reason).not.toBe("");
  }
  expect(run(d, { ...f, fetched_at: iso(anchor - 6 * hour) }).reason).toBe("");
  expect(
    run(d, { ...f, later_hours: all.slice(24, 72) }, anchor + 1).prediction,
  ).toBeNull();
});
