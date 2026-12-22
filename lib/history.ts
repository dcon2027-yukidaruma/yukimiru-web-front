import { readValue, type Sample, type SensorState } from "./dashboard";
import {
  calibratedReadingState,
  loadKg,
  type LoadCellCalibration,
} from "./load-cell-calibration";

export type HistoryRecord = {
  date: string;
  value: number | null;
  state: SensorState;
  error?: string;
};

export function calibratedHistoryRecord(
  record: HistoryRecord,
  calibration: LoadCellCalibration,
): HistoryRecord {
  const value = loadKg(record.value, calibration);
  return {
    ...record,
    value,
    state: calibratedReadingState(record.state, value),
  };
}

const calibrationRequired = new Set([
  "hx711_10kg",
  "hx711_5kg",
  "hc_sr04",
  "uart",
  "ads1115",
]);

const japanDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const japanTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function formatHistoryTime(date: string): string {
  return japanTime.format(new Date(date));
}

export function formatHistoryDate(date: string): string {
  return japanDate.format(new Date(date));
}

export function historyRecords(
  samples: Sample[],
  sensor: string,
  key: string,
  start: string,
  end: string,
  demo = false,
): HistoryRecord[] {
  return samples
    .filter((sample) => {
      if (!start && !end) return true;
      const day = formatHistoryDate(sample.observed_at);
      return (!start || day >= start) && (!end || day <= end);
    })
    .sort(
      (left, right) =>
        Date.parse(left.observed_at) - Date.parse(right.observed_at),
    )
    .map((sample) => {
      const reading = sample.readings[sensor];
      const value = readValue(sample, sensor, key, demo);
      let state: SensorState;
      if (!reading || reading.status === "missing") {
        state = "missing";
      } else if (
        reading.status === "disconnected" ||
        reading.status === "not_connected"
      ) {
        state = "not_connected";
      } else if (reading.status !== "ok" && reading.status !== "uncalibrated") {
        state = "read_error";
      } else if (value === null) {
        state = "missing";
      } else {
        state =
          reading.status === "uncalibrated" ||
          (!demo && calibrationRequired.has(sensor))
            ? "uncalibrated"
            : "ok";
      }
      return {
        date: sample.observed_at,
        value,
        state,
        error: reading?.error,
      };
    });
}
