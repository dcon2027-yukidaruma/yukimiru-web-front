import { readValue, type Dashboard } from "./dashboard";
import { isCalibrationCounts } from "./load-cell-calibration";
import { plateArrival } from "./plate-arrival";
import type { WeatherForecast } from "./weather";

export type PlateProfile = {
  zeroCounts: number;
  loadedCounts: number;
  referenceKg: number;
  // A separately confirmed empty plate changes the intercept only.
  tareCounts?: number;
};

export function validProfile(p: PlateProfile): boolean {
  return (
    isCalibrationCounts(p?.zeroCounts) &&
    isCalibrationCounts(p.loadedCounts) &&
    (p.tareCounts === undefined || isCalibrationCounts(p.tareCounts)) &&
    p.zeroCounts !== p.loadedCounts &&
    Number.isFinite(p.referenceKg) &&
    p.referenceKg > 0 &&
    p.referenceKg <= 5
  );
}

const hourMs = 3_600_000;
const horizon = 72;
const cell = "hx711_5kg";

type PlateForecast = {
  reason: string;
  massKg: number | null;
  prediction: {
    reachedHour: number | null;
    start: number;
    end: number;
    scores: number[];
    snowfallCm: number;
  } | null;
};

function hold(reason: string, massKg: number | null = null): PlateForecast {
  return { reason, massKg, prediction: null };
}

function timestamp(value: string | null): number {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
      value,
    )
  )
    return NaN;
  const date = value.slice(0, 10);
  return Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
    ? Date.parse(value)
    : NaN;
}

// Experimental central load on the 5 kg channel only. This does not alter
// dashboard calibration, estimate total roof load or recommend work.
export function plateForecast(
  data: Dashboard | null,
  forecast: WeatherForecast | null,
  now: number,
  profile: PlateProfile,
  thresholdKg: number,
): PlateForecast {
  const latest = data?.latest;
  if (
    !data ||
    !latest ||
    data.device_id !== "roof-01" ||
    latest.device_id !== data.device_id ||
    data.source !== "measured" ||
    latest.source !== "measured"
  )
    return hold("roof-01 の実測データが必要です。");

  const age = now - timestamp(latest.observed_at);
  if (data.stale !== false || !Number.isFinite(age) || age < 0 || age > 112_500)
    return hold("時刻が確かな直近の計測値を待っています。");

  if (!validProfile(profile))
    return hold("受け板のゼロ点と基準荷重の設定を確認してください。");
  const state = data.sensor_states?.[cell];
  const reading = latest.readings?.[cell];
  if (!reading || reading.error || (state !== "ok" && state !== "uncalibrated"))
    return hold("5 kg用ロードセルの正常な読み値を待っています。");
  const counts = readValue(latest, cell, "counts");
  if (!isCalibrationCounts(counts))
    return hold("5 kg用ロードセルの値が欠測、異常または飽和しています。");

  // Preserve negative readings and negative slopes. Rounding or clamping
  // before the range check would admit values outside the experiment.
  const ratio =
    (counts - (profile.tareCounts ?? profile.zeroCounts)) /
    (profile.loadedCounts - profile.zeroCounts);
  const massKg = ratio === 0 ? 0 : ratio * profile.referenceKg;
  if (ratio < 0 || ratio > 1)
    return hold("換算値がゼロ点から基準荷重までの範囲を外れています。", massKg);
  if (
    !Number.isFinite(thresholdKg) ||
    thresholdKg < 0.01 ||
    thresholdKg > profile.referenceKg
  )
    return hold("目安は0.01 kg以上、基準荷重以下に設定してください。", massKg);

  if (forecast?.status !== "fresh" || forecast.provider !== "Open-Meteo")
    return hold("最新の気象予報を待っています。", massKg);
  const forecastAge = now - timestamp(forecast.fetched_at);
  if (
    !Number.isFinite(forecastAge) ||
    forecastAge < 0 ||
    forecastAge > 6 * hourMs
  )
    return hold("取得時刻が過去6時間以内の予報が必要です。", massKg);

  const missing =
    "次の正時から72時間分の連続した降雪量と気温の予報が必要です。";
  if (
    !Array.isArray(forecast.hours) ||
    !Array.isArray(forecast.later_hours ?? [])
  )
    return hold(missing, massKg);

  const start = Math.ceil(now / hourMs) * hourMs;
  const end = start + horizon * hourMs;
  const inputs = [];
  let previous: number | null = null;
  let snowfallCm = 0;
  for (const hour of [...forecast.hours, ...(forecast.later_hours ?? [])]) {
    const time = timestamp(hour?.time);
    if (
      !Number.isFinite(time) ||
      time <= now ||
      time % hourMs !== 0 ||
      (previous !== null && time !== previous + hourMs)
    )
      return hold(missing, massKg);
    previous = time;
    // An interval ending at start is already in progress. Never count it.
    if (time <= start || time > end) continue;
    const { snowfall_cm, temperature_c } = hour;
    if (
      snowfall_cm === null ||
      !Number.isFinite(snowfall_cm) ||
      snowfall_cm < 0 ||
      snowfall_cm > 1000 ||
      temperature_c === null ||
      !Number.isFinite(temperature_c) ||
      temperature_c < -100 ||
      temperature_c > 100
    )
      return hold(missing, massKg);
    inputs.push({ snowfall_cm, temperature_c });
    snowfallCm += snowfall_cm;
  }
  if (inputs.length !== horizon) return hold(missing, massKg);
  const result = plateArrival(massKg, thresholdKg, inputs);
  return {
    reason: "",
    massKg,
    prediction: { ...result, start, end, snowfallCm },
  };
}
