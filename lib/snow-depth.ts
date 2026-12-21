import {
  isDeviceId,
  readValue,
  sensorState,
  type Dashboard,
  type Source,
} from "./dashboard";

export type SnowDepthCalibration = {
  deviceId: string;
  source: Source;
  referenceDistanceCm: number;
  direction: "vertical_down";
  calibratedAt: string;
};

export type SnowDepthResult = {
  status:
    | "available"
    | "unconfigured"
    | "unavailable"
    | "stale"
    | "out_of_range"
    | "awaiting_reading";
  depthCm: number | null;
  distanceCm: number | null;
};

export const referenceDistanceRangeCm = { minExclusive: 2, max: 400 } as const;

export function parseSnowDepthCalibration(
  value: unknown,
): SnowDepthCalibration | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const settings = value as Record<string, unknown>;
  const { deviceId, source, referenceDistanceCm, direction, calibratedAt } =
    settings;
  if (
    !isDeviceId(deviceId) ||
    (source !== "measured" && source !== "simulation") ||
    typeof referenceDistanceCm !== "number" ||
    !Number.isFinite(referenceDistanceCm) ||
    referenceDistanceCm <= referenceDistanceRangeCm.minExclusive ||
    referenceDistanceCm > referenceDistanceRangeCm.max ||
    direction !== "vertical_down" ||
    typeof calibratedAt !== "string" ||
    !Number.isFinite(Date.parse(calibratedAt)) ||
    new Date(calibratedAt).toISOString() !== calibratedAt
  )
    return null;
  return { deviceId, source, referenceDistanceCm, direction, calibratedAt };
}

export function calculateSnowDepth(
  data: Dashboard | null,
  calibration: SnowDepthCalibration | null,
  disconnected: boolean,
): SnowDepthResult {
  const result = (
    status: SnowDepthResult["status"],
    distanceCm: number | null = null,
    depthCm: number | null = null,
  ): SnowDepthResult => ({ status, depthCm, distanceCm });

  if (!data) return result("unavailable");
  const settings = parseSnowDepthCalibration(calibration);
  const configured =
    settings !== null &&
    settings.deviceId === data.device_id &&
    settings.source === data.source;
  const latest = data.latest;
  if (!latest) return result(configured ? "unavailable" : "unconfigured");
  if (latest.device_id !== data.device_id || latest.source !== data.source)
    return result("unavailable");

  const observedAt = Date.parse(latest.observed_at);
  const serverTime =
    data.server_time === undefined ? null : Date.parse(data.server_time);
  if (
    !Number.isFinite(observedAt) ||
    (serverTime !== null &&
      (!Number.isFinite(serverTime) || observedAt > serverTime))
  )
    return result("unavailable");
  if (disconnected || data.stale) return result("stale");

  const quality = sensorState(data, "hc_sr04");
  const distance =
    quality === "ok" || quality === "uncalibrated"
      ? readValue(latest, "hc_sr04", "distance_cm")
      : null;
  if (!configured) return result("unconfigured", distance);
  const calibratedAt = Date.parse(settings.calibratedAt);
  if (serverTime !== null && calibratedAt > serverTime)
    return result("unconfigured", distance);
  if (observedAt < calibratedAt) return result("awaiting_reading", distance);
  if (distance === null) return result("unavailable");

  // HC-SR04 reports distance in centimetres. A vertical sensor installed at
  // a fixed point measures a shorter distance when snow covers the roof.
  const depth = settings.referenceDistanceCm - distance;
  if (depth < 0) return result("out_of_range", distance);
  return result("available", distance, Math.round(depth * 100) / 100);
}
