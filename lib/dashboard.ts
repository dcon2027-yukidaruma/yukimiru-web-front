export type Source = "measured" | "simulation";
export type SensorState =
  "ok" | "uncalibrated" | "not_connected" | "read_error" | "missing";
export type Reading = {
  status: string;
  values?: Record<string, unknown>;
  error?: string;
};
export type Sample = {
  device_id: string;
  observed_at: string;
  source: Source;
  readings: Record<string, Reading>;
};
export type Candidate = {
  date: string;
  status: string;
  reason: string;
  source: string;
  uncertainty: string;
};
export type Dashboard = {
  device_id: string;
  source: Source;
  latest: Sample | null;
  history: Sample[];
  candidates: Candidate[];
  stale: boolean;
  sensor_states: Record<string, SensorState>;
  history_limited?: boolean;
};

type Metric = {
  key: string;
  label: string;
  unit: string;
  digits?: number;
  range: [number, number];
};
type Sensor = {
  id: string;
  name: string;
  model: string;
  note?: string;
  metrics: Metric[];
};
export const sensors: Sensor[] = [
  {
    id: "am2302",
    name: "気温・湿度",
    model: "AM2302",
    metrics: [
      { key: "temperature_c", label: "気温", unit: "℃", range: [-40, 80] },
      { key: "humidity_percent", label: "湿度", unit: "%", range: [0, 100] },
    ],
  },
  {
    id: "ds18b20",
    name: "防水温度",
    model: "DS18B20",
    metrics: [
      { key: "temperature_c", label: "温度", unit: "℃", range: [-55, 125] },
    ],
  },
  {
    id: "hc_sr04",
    name: "超音波距離",
    model: "HC-SR04",
    note: "測定した距離です。積雪深の算出には基準距離の校正が必要です。",
    metrics: [
      { key: "distance_cm", label: "距離", unit: "cm", range: [2, 400] },
    ],
  },
  {
    id: "hx711_10kg",
    name: "ロードセル（10kg用）",
    model: "HX711",
    note: "未校正の生データ（counts）です。",
    metrics: [
      {
        key: "counts",
        label: "生データ",
        unit: "counts",
        digits: 0,
        range: [-8388608, 8388607],
      },
    ],
  },
  {
    id: "hx711_5kg",
    name: "ロードセル（5kg用）",
    model: "HX711",
    note: "未校正の生データ（counts）です。",
    metrics: [
      {
        key: "counts",
        label: "生データ",
        unit: "counts",
        digits: 0,
        range: [-8388608, 8388607],
      },
    ],
  },
  {
    id: "uart",
    name: "水中超音波距離",
    model: "SEN0598",
    note: "測定した距離です。積雪深の算出には基準距離の校正が必要です。",
    metrics: [
      {
        key: "distance_mm",
        label: "距離",
        unit: "mm",
        digits: 0,
        range: [20, 3000],
      },
    ],
  },
  {
    id: "ads1115",
    name: "曲げ・反射センサー",
    model: "ADS1115",
    note: "電圧の生データです。",
    metrics: [
      {
        key: "bend_1.volts",
        label: "曲げ1",
        unit: "V",
        digits: 3,
        range: [-4.096, 4.096],
      },
      {
        key: "bend_2.volts",
        label: "曲げ2",
        unit: "V",
        digits: 3,
        range: [-4.096, 4.096],
      },
      {
        key: "rpr_220.volts",
        label: "反射",
        unit: "V",
        digits: 3,
        range: [-4.096, 4.096],
      },
    ],
  },
];

export const series = sensors.flatMap((sensor) =>
  sensor.metrics.map((metric) => ({
    ...metric,
    sensor: sensor.id,
    id: `${sensor.id}:${metric.key}`,
    title: `${sensor.name} / ${metric.label}`,
  })),
);

export const sourceLabels: Record<string, string> = {
  measured: "実測",
  simulation: "シミュレーション（デモ）",
  observation: "気象観測履歴",
  weather_observation: "気象観測履歴",
  forecast: "気象予報",
  simulation_forecast: "仮定の予報シナリオ（デモ）",
  none: "出典なし・データ不足",
};
export const stateLabels: Record<SensorState, string> = {
  ok: "正常",
  uncalibrated: "未校正",
  not_connected: "未接続",
  read_error: "取得エラー",
  missing: "欠測",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readValue(
  sample: Sample | null,
  sensor: string,
  key: string,
): number | null {
  const reading = sample?.readings[sensor];
  if (reading?.status !== "ok" && reading?.status !== "uncalibrated")
    return null;
  const metric = series.find(
    (item) => item.sensor === sensor && item.key === key,
  );
  if (!metric) return null;
  let value: unknown = reading.values;
  for (const part of key.split("."))
    value = isRecord(value) ? value[part] : undefined;
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= metric.range[0] &&
    value <= metric.range[1] &&
    (metric.digits !== 0 || Number.isInteger(value))
    ? value
    : null;
}

export function sensorState(
  dashboard: Dashboard,
  sensorId: string,
): SensorState {
  const sensor = sensors.find(({ id }) => id === sensorId);
  if (!sensor || !dashboard.latest?.readings[sensorId]) return "missing";
  const reported = dashboard.sensor_states[sensorId];
  if (reported !== "ok" && reported !== "uncalibrated")
    return reported ?? "missing";
  if (
    sensor.metrics.every(
      ({ key }) => readValue(dashboard.latest, sensorId, key) === null,
    )
  )
    return "missing";
  return reported;
}

export function formatValue(value: number | null, digits = 1): string {
  return value === null
    ? "―"
    : new Intl.NumberFormat("ja-JP", { maximumFractionDigits: digits }).format(
        value,
      );
}

export function formatSensorError(sensorId: string, error: string): string {
  if (sensorId !== "uart") return error;
  if (error.startsWith("no complete SEN0598 frame")) {
    return "センサーから正常な応答がありません。";
  }
  if (
    error === "SEN0598 frame header mismatch" ||
    error === "SEN0598 checksum mismatch"
  ) {
    return "センサーから受信したデータに異常があります。";
  }
  if (error.startsWith("SEN0598 distance out of range")) {
    return "測定距離がセンサーの測定範囲外です。";
  }
  if (error === "UART disconnected") {
    return "センサーと通信できません。";
  }
  return "センサーの計測値を取得できませんでした。";
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function historyPoints(history: Sample[], sensor: string, key: string) {
  return [...history]
    .sort(
      (left, right) =>
        Date.parse(left.observed_at) - Date.parse(right.observed_at),
    )
    .map((sample) => ({
      date: sample.observed_at,
      value: readValue(sample, sensor, key),
    }));
}

function isSample(
  value: unknown,
  device: string,
  source: Source,
): value is Sample {
  if (
    !isRecord(value) ||
    value.device_id !== device ||
    value.source !== source ||
    typeof value.observed_at !== "string" ||
    !Number.isFinite(Date.parse(value.observed_at)) ||
    !isRecord(value.readings)
  )
    return false;
  return Object.values(value.readings).every(
    (reading) =>
      isRecord(reading) &&
      typeof reading.status === "string" &&
      (reading.values === undefined || isRecord(reading.values)) &&
      (reading.error === undefined || typeof reading.error === "string"),
  );
}

function isCandidate(value: unknown): value is Candidate {
  return (
    isRecord(value) &&
    ["date", "status", "reason", "source", "uncertainty"].every(
      (key) => typeof value[key] === "string",
    )
  );
}

export function parseDashboard(
  value: unknown,
  device: string,
  source: Source,
): Dashboard {
  if (
    !isRecord(value) ||
    value.device_id !== device ||
    value.source !== source ||
    (value.latest !== null && !isSample(value.latest, device, source)) ||
    !Array.isArray(value.history) ||
    !value.history.every((sample) => isSample(sample, device, source)) ||
    !Array.isArray(value.candidates) ||
    !value.candidates.every(isCandidate) ||
    typeof value.stale !== "boolean" ||
    !isRecord(value.sensor_states) ||
    !Object.values(value.sensor_states).every(
      (state) => typeof state === "string" && Object.hasOwn(stateLabels, state),
    )
  ) {
    throw new Error("データ形式が正しくありません。");
  }
  return value as Dashboard;
}

function compareObservationTimes(left: string, right: string) {
  // Date.parse only retains milliseconds; the API preserves microseconds.
  const fraction = (value: string) =>
    Number((value.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0").slice(3, 9));
  return (
    Date.parse(left) - Date.parse(right) || fraction(left) - fraction(right)
  );
}

export function mergeLiveReading(
  dashboard: Dashboard | null,
  update: Dashboard,
): Dashboard {
  const sample = update.latest;
  if (!sample) return dashboard ?? update;
  const history = (dashboard?.history ?? []).filter(
    (entry) =>
      compareObservationTimes(entry.observed_at, sample.observed_at) !== 0,
  );
  history.push(sample);
  history.sort((a, b) => compareObservationTimes(a.observed_at, b.observed_at));
  const latest = dashboard?.latest;
  const metadata =
    latest &&
    compareObservationTimes(latest.observed_at, sample.observed_at) > 0
      ? dashboard!
      : update;
  return {
    ...metadata,
    history: history.slice(-1000),
    history_limited:
      dashboard?.history_limited ||
      update.history_limited ||
      history.length > 1000,
  };
}

export const apiOrigin =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";
export const deviceId = "roof-01";

function dashboardUrl(path: string, source: Source): URL {
  const url = new URL(path, apiOrigin);
  url.search = new URLSearchParams({ device_id: deviceId, source }).toString();
  return url;
}

export function dashboardEventsUrl(source: Source): string {
  return dashboardUrl("/api/v1/events", source).toString();
}

export async function fetchDashboard(
  source: Source,
  signal: AbortSignal,
): Promise<Dashboard> {
  const url = dashboardUrl("/api/v1/dashboard", source);
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok)
    throw new Error(`データを取得できません（${response.status}）。`);
  return parseDashboard(await response.json(), deviceId, source);
}

export async function fetchHistoryDashboard(
  source: Source,
  signal: AbortSignal,
  start: string,
  end: string,
): Promise<Dashboard> {
  const url = dashboardUrl("/api/v1/history", source);
  const invalidPeriod = start && end && start > end;
  if (!invalidPeriod) {
    if (start) url.searchParams.set("start", start);
    if (end) url.searchParams.set("end", end);
  }
  const history: Sample[] = [];
  const cursors = new Set<string>();
  let latest: Sample | null = null;
  let next: string | null = null;
  const allowLegacy = process.env.NEXT_PUBLIC_ENVIRONMENT !== "production";
  do {
    if (next) url.searchParams.set("cursor", next);
    let response: Response;
    try {
      response = await fetch(url, { signal, cache: "no-store" });
    } catch (error) {
      if (!next && allowLegacy && !signal.aborted)
        return fetchDashboard(source, signal);
      throw error;
    }
    if (!next && allowLegacy && response.status === 404)
      return fetchDashboard(source, signal);
    if (!response.ok)
      throw new Error(`履歴を取得できません（${response.status}）。`);
    const page: unknown = await response.json();
    if (
      !isRecord(page) ||
      !Array.isArray(page.samples) ||
      !page.samples.every((sample) => isSample(sample, deviceId, source)) ||
      (page.latest !== null && !isSample(page.latest, deviceId, source)) ||
      (page.next !== null && typeof page.next !== "string")
    ) {
      throw new Error("履歴データの形式が正しくありません。");
    }
    if (!next) latest = page.latest as Sample | null;
    history.push(...(page.samples as Sample[]));
    next = page.next as string | null;
    if (next && (cursors.has(next) || page.samples.length === 0))
      throw new Error("履歴のページ取得に失敗しました。");
    if (next) cursors.add(next);
  } while (next && history.length < 1000 && !invalidPeriod);
  return {
    device_id: deviceId,
    source,
    latest,
    history: invalidPeriod ? [] : history.slice(0, 1000).reverse(),
    stale: !latest || Date.now() - Date.parse(latest.observed_at) > 10 * 60_000,
    candidates: [],
    sensor_states: {},
    history_limited: !invalidPeriod && (next !== null || history.length > 1000),
  };
}
