import type { Sample } from "./dashboard";

const staleAfterMs = 10 * 60_000;

export function liveReadingLifetime(latest: Sample, serverTime?: string) {
  // A legacy push only certifies freshness at receipt. Never extend it on retry.
  const age = serverTime
    ? Date.parse(serverTime) - Date.parse(latest.observed_at)
    : 0;
  return age < 0 ? 0 : Math.max(0, staleAfterMs - age + 1);
}

export function isMeasurementStale(
  latest: Sample | null,
  serverTime: string | undefined,
  reported?: boolean,
): boolean {
  if (!latest || reported) return true;
  // Older dashboard responses already carry the API's decision. With no
  // decision or server clock (legacy history), freshness is unverifiable.
  if (serverTime === undefined) return reported ?? true;
  const age = Date.parse(serverTime) - Date.parse(latest.observed_at);
  return !Number.isFinite(age) || age > staleAfterMs;
}

let serverTimeOrigin: number | undefined;

export function recordServerTime(serverTime: string | undefined) {
  if (!serverTime) return;
  // A delayed response must not move the calibration clock backwards.
  const origin = Date.parse(serverTime) - performance.now();
  if (
    Number.isFinite(origin) &&
    (serverTimeOrigin === undefined || origin > serverTimeOrigin)
  )
    serverTimeOrigin = origin;
}

// Calibration is stored locally, including when settings are opened offline.
// Once a measurement response is available, use the server's time scale.
export function calibrationTimestamp(): string {
  return serverTimeOrigin === undefined
    ? new Date().toISOString()
    : new Date(serverTimeOrigin + performance.now()).toISOString();
}
