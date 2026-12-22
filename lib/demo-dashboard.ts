import { type Dashboard, type Sample, demoSensors } from "./dashboard";
import type { SnowDepthCalibration } from "./snow-depth";

export const demoCalibration: SnowDepthCalibration = {
  deviceId: "demo-roof",
  source: "simulation",
  referenceDistanceCm: 150,
  direction: "vertical_down",
  calibratedAt: "2000-01-01T00:00:00.000Z",
};

export function createDemoDashboard(now: Date): Dashboard {
  // Simulate a day of accumulating snow and the associated sensor readings.
  const history: Sample[] = Array.from({ length: 49 }, (_, index) => {
    const depth = 24 + index / 2;
    return {
      device_id: demoCalibration.deviceId,
      source: "simulation",
      observed_at: new Date(
        now.getTime() - (48 - index) * 30 * 60_000,
      ).toISOString(),
      readings: {
        am2302: {
          status: "ok",
          values: {
            temperature_c: -2 + Math.sin(index / 5) * 2,
            humidity_percent: 82 + Math.cos(index / 6) * 5,
          },
        },
        ds18b20: {
          status: "ok",
          values: { temperature_c: -1.8 + Math.sin(index / 7) },
        },
        hc_sr04: {
          status: "ok",
          values: { distance_cm: demoCalibration.referenceDistanceCm - depth },
        },
        hx711_10kg: {
          status: "ok",
          values: { load_kg: Math.round(depth * 10) / 100 },
        },
        hx711_5kg: {
          status: "ok",
          values: { load_kg: Math.round(depth * 5) / 100 },
        },
        uart: { status: "ok", values: { distance_mm: 1200 - index * 5 } },
        ads1115: {
          status: "ok",
          values: {
            bend_1: { volts: 1.25 + index * 0.008 },
            bend_2: { volts: 1.08 + index * 0.006 },
            rpr_220: { volts: 2.1 + index * 0.009 },
          },
        },
      },
    };
  });
  return {
    device_id: demoCalibration.deviceId,
    source: "simulation",
    latest: history[history.length - 1],
    history,
    candidates: [],
    stale: false,
    server_time: now.toISOString(),
    sensor_states: Object.fromEntries(demoSensors.map(({ id }) => [id, "ok"])),
  };
}
