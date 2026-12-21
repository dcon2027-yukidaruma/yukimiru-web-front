import type { Dashboard, Sample, Source } from "../lib/dashboard";

const sample = (observed_at: string, temperature: number): Sample => ({
  device_id: "roof-01",
  observed_at,
  source: "simulation",
  readings: {
    am2302: {
      status: "ok",
      values: { temperature_c: temperature, humidity_percent: 0 },
    },
    ds18b20: { status: "read_error", error: "CRC error" },
    hx711_10kg: { status: "ok", values: { counts: -8388608 } },
    hx711_5kg: { status: "ok", values: { counts: 8388607 } },
    hc_sr04: { status: "ok", values: { distance_cm: 2 } },
    uart: { status: "disconnected", error: "UART disconnected" },
    ads1115: {
      status: "ok",
      values: {
        bend_1: { volts: 0 },
        bend_2: { volts: -4.096 },
        rpr_220: { volts: 4.095 },
      },
    },
  },
});

const first = sample("2026-12-21T00:00:00Z", -40);
const gap = {
  ...sample("2026-12-21T00:01:00Z", 0),
  readings: { am2302: { status: "read_error" } },
};
const second = sample("2026-12-21T00:02:00Z", 0);
const latest = sample("2026-12-21T00:03:00Z", 80);
export const fixture: Dashboard = {
  device_id: "roof-01",
  source: "simulation",
  latest,
  history: [latest, first, gap, second],
  candidates: [
    {
      date: "2026-12-21",
      status: "candidate",
      reason: "降雪が少ない仮定です。",
      source: "simulation_forecast",
      uncertainty: "仮定の条件です。",
    },
    {
      date: "2026-12-22",
      status: "unavailable",
      reason: "必要な情報がありません。",
      source: "none",
      uncertainty: "判定条件が不足しています。",
    },
  ],
  stale: false,
  sensor_states: {
    am2302: "ok",
    ds18b20: "read_error",
    hx711_10kg: "uncalibrated",
    hx711_5kg: "uncalibrated",
    hc_sr04: "uncalibrated",
    uart: "not_connected",
    ads1115: "uncalibrated",
  },
};
export function emptyDashboard(source: Source): Dashboard {
  return {
    device_id: "roof-01",
    source,
    latest: null,
    history: [],
    candidates: [],
    stale: true,
    sensor_states: {},
  };
}
