import {
  deviceId,
  isDeviceId,
  isLoadCellId,
  loadCellCapacity,
  readValue,
  sensorState,
  type Dashboard,
  type LoadCellId,
  type SensorState,
} from "./dashboard";

export type LoadCellCalibration = {
  deviceId: string;
  sensorId: LoadCellId;
  zeroCounts: number;
  loadedCounts: number;
  referenceKg: number;
  calibratedAt: string;
};

export type LoadCellCalibrations = Record<
  LoadCellId,
  LoadCellCalibration | null
>;

export const emptyLoadCellCalibrations: LoadCellCalibrations = {
  hx711_10kg: null,
  hx711_5kg: null,
};

export const countsRange = { min: -8388608, max: 8388607 };

export function isCalibrationCounts(value: unknown): value is number {
  // The two ADC limits can indicate clipping, so reject them as references.
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > countsRange.min &&
    value < countsRange.max
  );
}

export function parseLoadCellCalibration(
  value: unknown,
): LoadCellCalibration | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const {
    deviceId,
    sensorId,
    zeroCounts,
    loadedCounts,
    referenceKg,
    calibratedAt,
  } = value as Record<string, unknown>;
  if (
    !isDeviceId(deviceId) ||
    !isLoadCellId(sensorId) ||
    !isCalibrationCounts(zeroCounts) ||
    !isCalibrationCounts(loadedCounts) ||
    loadedCounts === zeroCounts ||
    typeof referenceKg !== "number" ||
    !Number.isFinite(referenceKg) ||
    referenceKg <= 0 ||
    referenceKg > loadCellCapacity[sensorId] ||
    typeof calibratedAt !== "string" ||
    !Number.isFinite(Date.parse(calibratedAt)) ||
    new Date(calibratedAt).toISOString() !== calibratedAt
  )
    return null;
  return {
    deviceId,
    sensorId,
    zeroCounts,
    loadedCounts,
    referenceKg,
    calibratedAt,
  };
}

export function loadKg(
  counts: number | null,
  calibration: LoadCellCalibration,
): number | null {
  if (
    counts === null ||
    !Number.isInteger(counts) ||
    counts < countsRange.min ||
    counts > countsRange.max
  )
    return null;
  // A negative slope is valid when the load cell signal decreases under load.
  const kg =
    ((counts - calibration.zeroCounts) * calibration.referenceKg) /
    (calibration.loadedCounts - calibration.zeroCounts);
  const rounded = Number(kg.toFixed(2));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function calibrationForSensor(
  calibrations: LoadCellCalibrations,
  sensor: string,
) {
  return isLoadCellId(sensor) ? calibrations[sensor] : null;
}

export function calibrationForMetric(
  calibrations: LoadCellCalibrations,
  metric: string,
) {
  const [sensor, key] = metric.split(":");
  return key === "counts" ? calibrationForSensor(calibrations, sensor) : null;
}

export function calibratedStateFilter(
  filter: SensorState | "all",
  calibration: LoadCellCalibration | null,
) {
  // The API classifies valid HX711 counts as uncalibrated. The browser owns
  // the conversion, so map the display filter to the corresponding raw state.
  if (!calibration) return filter;
  if (filter === "ok") return "uncalibrated";
  if (filter === "uncalibrated") return "ok";
  return filter;
}

export function calibratedReadingState(
  state: SensorState,
  kg: number | null,
): SensorState {
  if (state !== "ok" && state !== "uncalibrated") return state;
  return kg === null ? "missing" : "ok";
}

export function currentLoadCellReading(
  data: Dashboard | null,
  sensor: LoadCellId,
  disconnected: boolean,
  now: string,
) {
  const latest = data?.latest;
  if (
    !data ||
    !latest ||
    data.source !== "measured" ||
    data.device_id !== deviceId ||
    latest.source !== "measured" ||
    latest.device_id !== deviceId ||
    disconnected ||
    data.stale
  )
    return null;
  const age = Date.parse(now) - Date.parse(latest.observed_at);
  if (!Number.isFinite(age) || age < 0 || age > 10 * 60_000) return null;
  const state = sensorState(data, sensor);
  if (state !== "ok" && state !== "uncalibrated") return null;
  const counts = readValue(latest, sensor, "counts");
  if (!isCalibrationCounts(counts)) return null;
  return { counts, observedAt: latest.observed_at };
}
