import { apiOrigin, deviceId, type Source } from "./dashboard";

export const defaultSnowRemovalThreshold = 1.35;

export const recommendationInputMetrics = [
  { key: "snow_mass_kg", label: "積雪の質量", unit: "kg", digits: 3 },
  { key: "distance_cm", label: "距離", unit: "cm", digits: 1 },
  { key: "probe_temperature_c", label: "プローブ温度", unit: "℃", digits: 1 },
  { key: "air_temperature_c", label: "気温", unit: "℃", digits: 1 },
  { key: "humidity_percent", label: "湿度", unit: "%RH", digits: 1 },
] as const;

type InputMetric = (typeof recommendationInputMetrics)[number]["key"];
type Latest = Record<InputMetric, number | null> & { observed_at: string };
type TimeWindow = { start: string; end: string };
type Slot = TimeWindow & { score: number; before_limit: boolean };
type ResultStatus =
  "candidate" | "not_reached" | "already_reached" | "no_slot" | "unavailable";

export type SnowRemovalRecommendation = {
  as_of: string | null;
  status: ResultStatus;
  reason: string | null;
  candidate: Slot | null;
  weather_reference: TimeWindow | null;
  slots: Slot[];
  latest: Latest | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isTime(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isWindow(value: unknown): value is TimeWindow {
  return (
    isRecord(value) &&
    isTime(value.start) &&
    isTime(value.end) &&
    Date.parse(value.start) < Date.parse(value.end)
  );
}

function isSlot(value: unknown): value is Slot {
  return (
    isRecord(value) &&
    typeof value.score === "number" &&
    value.score >= 0 &&
    value.score <= 1 &&
    typeof value.before_limit === "boolean" &&
    isWindow(value)
  );
}

function isLatest(value: unknown): value is Latest {
  return (
    isRecord(value) &&
    isTime(value.observed_at) &&
    recommendationInputMetrics.every(
      ({ key }) => value[key] === null || Number.isFinite(value[key]),
    )
  );
}

function parseRecommendation(
  value: unknown,
  source: Source,
): SnowRemovalRecommendation {
  if (
    !isRecord(value) ||
    value.source !== source ||
    (value.as_of !== null && !isTime(value.as_of)) ||
    value.uncertainty !== "unvalidated_on_real_snow" ||
    (value.status !== "unavailable" &&
      (source !== "simulation" || value.model_source !== "simulation")) ||
    (value.status !== "candidate" &&
      value.status !== "not_reached" &&
      value.status !== "already_reached" &&
      value.status !== "no_slot" &&
      value.status !== "unavailable") ||
    (value.reason !== null && typeof value.reason !== "string") ||
    (value.status === "candidate"
      ? !isSlot(value.candidate) || !value.candidate.before_limit
      : value.candidate !== null) ||
    (value.weather_reference !== null &&
      (value.status !== "not_reached" || !isWindow(value.weather_reference))) ||
    !Array.isArray(value.slots) ||
    !value.slots.every(isSlot) ||
    (value.status === "unavailable" && value.slots.length !== 0) ||
    (value.latest !== null && !isLatest(value.latest))
  ) {
    throw new Error("除雪日時の提案データを確認できません。");
  }
  return value as SnowRemovalRecommendation;
}

export async function fetchSnowRemovalRecommendation(
  source: Source,
  threshold: number,
  signal: AbortSignal,
): Promise<SnowRemovalRecommendation> {
  const url = new URL("/api/v1/snow-removal/recommendation", apiOrigin);
  url.search = new URLSearchParams({
    device_id: deviceId,
    source,
    threshold_kg: String(threshold),
  }).toString();
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("除雪日時の提案を取得できません。");
  return parseRecommendation(await response.json(), source);
}
