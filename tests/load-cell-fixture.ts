import type { Dashboard, Sample } from "../lib/dashboard";
import { fixture } from "./fixtures";

export function measuredLoadDashboard(
  observedAt: string,
  ten: number,
  five: number,
  history: Sample[] = [],
): Dashboard {
  const latest: Sample = {
    ...fixture.latest!,
    observed_at: observedAt,
    source: "measured",
    readings: {
      am2302: {
        status: "ok",
        values: { temperature_c: -2.3, humidity_percent: 81.3 },
      },
      ds18b20: { status: "ok", values: { temperature_c: -1.3 } },
      hc_sr04: { status: "ok", values: { distance_cm: 102 } },
      uart: { status: "ok", values: { distance_mm: 960 } },
      ads1115: {
        status: "ok",
        values: {
          bend_1: { volts: 1.634 },
          bend_2: { volts: 1.368 },
          rpr_220: { volts: 2.532 },
        },
      },
      hx711_10kg: { status: "ok", values: { counts: ten } },
      hx711_5kg: { status: "ok", values: { counts: five } },
    },
  };
  return {
    ...fixture,
    source: "measured",
    sensor_states: {
      ...fixture.sensor_states,
      ds18b20: "ok",
      uart: "uncalibrated",
    },
    latest,
    history: [...history, latest],
    server_time: new Date(Date.parse(observedAt) + 1000).toISOString(),
  };
}
