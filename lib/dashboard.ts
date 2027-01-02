import { isMeasurementStale, recordServerTime } from "./freshness";
import { historySyncRevision } from "../worker/history-revision.js";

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
type HistoryEntry = [key: string, etag: string | null];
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
  server_time?: string;
  sensor_states: Record<string, SensorState>;
  history_limited?: boolean;
  history_pending?: boolean;
  history_entries?: HistoryEntry[];
  history_latest_entry?: HistoryEntry | null;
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

export const distanceCmMetric = {
  key: "distance_cm",
  label: "距離",
  unit: "cm",
  digits: 2,
  range: [2, 400],
} satisfies Metric;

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
    metrics: [distanceCmMetric],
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

// Sample data includes calibrated loads within the respective cell capacities.
export const loadCellCapacity = {
  hx711_10kg: 10,
  hx711_5kg: 5,
} as const;
export type LoadCellId = keyof typeof loadCellCapacity;
export const loadCellIds = Object.keys(loadCellCapacity) as LoadCellId[];

export function isLoadCellId(value: unknown): value is LoadCellId {
  return typeof value === "string" && Object.hasOwn(loadCellCapacity, value);
}

export const demoSensors: Sensor[] = sensors.map((sensor) => {
  if (!isLoadCellId(sensor.id)) return sensor;
  const capacity = loadCellCapacity[sensor.id];
  return {
    ...sensor,
    note: undefined,
    metrics: [
      {
        key: "load_kg",
        label: "荷重",
        unit: "kg",
        digits: 2,
        range: [0, capacity],
      },
    ],
  };
});

function sensorSeries(items: Sensor[]) {
  return items.flatMap((sensor) =>
    sensor.metrics.map((metric) => ({
      ...metric,
      sensor: sensor.id,
      id: `${sensor.id}:${metric.key}`,
      title: `${sensor.name} / ${metric.label}`,
    })),
  );
}

export const series = sensorSeries(sensors);
export const demoSeries = sensorSeries(demoSensors);

// Wiring is specific to measured roof-01. Keep the raw sensor IDs and ranges
// for parsing and history queries, including on the legacy history route.
export function usesRoofProbe(source?: Source, device = deviceId) {
  return source === "measured" && device === "roof-01";
}

const probe = sensors.find(({ id }) => id === "ds18b20");
const enclosure = sensors.find(({ id }) => id === "am2302");
if (!probe || !enclosure) {
  throw new Error("roof-01の温度センサー定義がありません。");
}
export const roofSensors: Sensor[] = [
  {
    ...probe,
    name: "防水温度（屋外用）",
    note: "DS18B20の設置場所の温度です。欠測時にはほかの温度で補いません。",
  },
  {
    ...enclosure,
    name: "Pi筐体内の温湿度",
    note: "AM2302で筐体内の発熱と湿度を確認します。CPU温度は測定していません。",
    metrics: enclosure.metrics.map((metric) => ({
      ...metric,
      label: metric.key === "temperature_c" ? "温度" : "湿度",
    })),
  },
  ...sensors.filter((sensor) => sensor !== probe && sensor !== enclosure),
];
export const roofSeries = sensorSeries(roofSensors);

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
  demo = false,
): number | null {
  const reading = sample?.readings[sensor];
  if (reading?.status !== "ok" && reading?.status !== "uncalibrated")
    return null;
  const metric = (demo ? demoSeries : series).find(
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
  demo = false,
): SensorState {
  const sensor = (demo ? demoSensors : sensors).find(
    ({ id }) => id === sensorId,
  );
  if (!sensor || !dashboard.latest?.readings[sensorId]) return "missing";
  const reported = dashboard.sensor_states[sensorId];
  if (reported !== "ok" && reported !== "uncalibrated")
    return reported ?? "missing";
  if (
    sensor.metrics.every(
      ({ key }) => readValue(dashboard.latest, sensorId, key, demo) === null,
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

export function formatTime(
  value: string,
  timeStyle: "short" | "medium" = "short",
): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    dateStyle: "medium",
    timeStyle,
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
    (value.server_time !== undefined &&
      (typeof value.server_time !== "string" ||
        !Number.isFinite(Date.parse(value.server_time)))) ||
    !isRecord(value.sensor_states) ||
    !Object.values(value.sensor_states).every(
      (state) => typeof state === "string" && Object.hasOwn(stateLabels, state),
    )
  ) {
    throw new Error("データ形式が正しくありません。");
  }
  const data = value as Dashboard;
  recordServerTime(data.server_time);
  const stale = isMeasurementStale(data.latest, data.server_time, data.stale);
  return stale === data.stale ? data : { ...data, stale };
}

export function compareObservationTimes(left: string, right: string) {
  // Date.parse only retains milliseconds; the API preserves microseconds.
  const fraction = (value: string) =>
    Number((value.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0").slice(3, 9));
  return (
    Date.parse(left) - Date.parse(right) || fraction(left) - fraction(right)
  );
}

export function hasNewerReading(update: Dashboard, current: Dashboard | null) {
  const latest = update.latest;
  const previous = current?.latest;
  return (
    !!latest &&
    (!previous ||
      compareObservationTimes(latest.observed_at, previous.observed_at) > 0)
  );
}

export function mergeLiveReading(
  dashboard: Dashboard | null,
  update: Dashboard,
  fullHistory = false,
): Dashboard {
  const sample = update.latest;
  if (!sample) return dashboard ?? update;
  const history = (dashboard?.history ?? []).filter(
    (entry) =>
      compareObservationTimes(entry.observed_at, sample.observed_at) !== 0,
  );
  history.push(sample);
  history.sort((a, b) => compareObservationTimes(a.observed_at, b.observed_at));
  const metadata =
    dashboard && hasNewerReading(dashboard, update) ? dashboard : update;
  // A delayed reading can advance the server clock without replacing latest.
  const serverTime =
    dashboard?.server_time &&
    update.server_time &&
    compareObservationTimes(dashboard.server_time, update.server_time) > 0
      ? dashboard.server_time
      : (update.server_time ?? metadata.server_time);
  return {
    ...metadata,
    server_time: serverTime,
    stale: isMeasurementStale(metadata.latest, serverTime, metadata.stale),
    history: fullHistory ? history : history.slice(-1000),
    history_pending: dashboard?.history_pending,
    history_limited:
      !dashboard?.history_pending &&
      (dashboard?.history_limited ||
        update.history_limited ||
        (!fullHistory && history.length > 1000)),
  };
}

export const apiOrigin =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9._-]{1,64}$/.test(value);
}

export const deviceId = process.env.NEXT_PUBLIC_DEVICE_ID || "roof-01";
if (!isDeviceId(deviceId))
  throw new Error(
    "NEXT_PUBLIC_DEVICE_ID は半角英数字、ピリオド、ハイフン、アンダースコアの1〜64文字で指定してください。",
  );

function dashboardUrl(path: string, source: Source): URL {
  const url = new URL(path, apiOrigin);
  url.search = new URLSearchParams({ device_id: deviceId, source }).toString();
  return url;
}

export function dashboardEventsUrl(source: Source): string {
  return dashboardUrl("/api/v1/events", source).toString();
}

const requestTimeoutMilliseconds = 15_000;
const legacyHistory = Symbol("legacyHistory");

async function fetchDashboardJson(
  url: URL,
  parent: AbortSignal,
  label: "データ" | "履歴",
  allowLegacy = false,
): Promise<{ data: unknown; headers: Headers } | typeof legacyHistory> {
  parent.throwIfAborted();
  const timeout = new AbortController();
  const signal = AbortSignal.any([parent, timeout.signal]);
  const timer = setTimeout(
    () =>
      timeout.abort(
        new DOMException("取得時間を超過しました。", "TimeoutError"),
      ),
    requestTimeoutMilliseconds,
  );
  // Release the refresh queue even if a stalled fetch or body ignores abort.
  const aborted = new Promise<never>((_, reject) => {
    signal.onabort = () => reject(signal.reason);
  });
  try {
    let response: Response;
    try {
      response = await Promise.race([
        fetch(url, { signal, cache: "no-store" }),
        aborted,
      ]);
    } catch (error) {
      if (allowLegacy && !signal.aborted) return legacyHistory;
      throw error;
    }
    if (allowLegacy && response.status === 404) return legacyHistory;
    if (!response.ok)
      throw new Error(`${label}を取得できません（${response.status}）。`);
    return {
      data: await Promise.race([response.json(), aborted]),
      headers: response.headers,
    };
  } finally {
    clearTimeout(timer);
    signal.onabort = null;
  }
}

export async function fetchDashboard(
  source: Source,
  signal: AbortSignal,
  includeHistory = false,
): Promise<Dashboard> {
  const url = dashboardUrl("/api/v1/dashboard", source);
  if (!includeHistory) url.searchParams.set("history", "0");
  const result = await fetchDashboardJson(url, signal, "データ");
  if (result === legacyHistory) throw new Error("データを取得できません。");
  return parseDashboard(result.data, deviceId, source);
}

type HistoryOptions = {
  previous?: Dashboard;
  onFirstPage?: (data: Dashboard) => void;
};

function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "string" &&
    /^\d{20}\.json$/.test(value[0]) &&
    (value[1] === null || typeof value[1] === "string")
  );
}

function isHistoryEntries(value: unknown): value is HistoryEntry[] {
  return Array.isArray(value) && value.every(isHistoryEntry);
}

function entryId(entry: HistoryEntry): string {
  return JSON.stringify(entry);
}

async function fetchHistoryChanges(
  url: URL,
  signal: AbortSignal,
  source: Source,
  previous: Dashboard,
  previousEntries: HistoryEntry[],
): Promise<Dashboard | undefined> {
  const syncUrl = new URL(url);
  syncUrl.searchParams.set("sync", "1");
  syncUrl.searchParams.set("full", "1");
  syncUrl.searchParams.set(
    "revision",
    await historySyncRevision(
      previousEntries.toReversed(),
      Boolean(previous.history_limited),
    ),
  );
  const response = await fetchDashboardJson(syncUrl, signal, "履歴");
  if (response === legacyHistory) return undefined;
  const page = response.data;
  // A previous Worker version may still serve the ordinary GET API.
  if (!isRecord(page) || page.sync !== true) return undefined;
  if (
    typeof page.history_limited !== "boolean" ||
    (page.latest_entry !== null && !isHistoryEntry(page.latest_entry)) ||
    (page.unchanged !== true && !isHistoryEntries(page.entries))
  )
    throw new Error("履歴データの形式が正しくありません。");

  // Older servers return a bounded manifest. Fall back to cursor pages
  // rather than discarding records outside that manifest.
  if (page.history_limited) return undefined;

  const entries =
    page.unchanged === true
      ? previousEntries
      : (page.entries as HistoryEntry[]).toReversed();
  if (
    entries.some(
      (entry, index) => index > 0 && entries[index - 1][0] <= entry[0],
    )
  )
    throw new Error("履歴データの形式が正しくありません。");

  const readings = new Map(
    previousEntries.map((entry, index) => [
      entryId(entry),
      previous.history[index],
    ]),
  );
  if (previous.history_latest_entry && previous.latest)
    readings.set(entryId(previous.history_latest_entry), previous.latest);
  const needed = new Map(
    [...entries, ...(page.latest_entry ? [page.latest_entry] : [])]
      .filter((entry) => !readings.has(entryId(entry)))
      .map((entry) => [entryId(entry), entry]),
  );
  const missing = [...needed.values()];
  while (missing.length) {
    const batch = missing.slice(0, 100);
    const itemsUrl = dashboardUrl("/api/v1/history", source);
    itemsUrl.searchParams.set("keys", batch.map(([key]) => key).join(","));
    const result = await fetchDashboardJson(itemsUrl, signal, "履歴");
    if (result === legacyHistory) return undefined;
    const items = result.data;
    if (
      !isRecord(items) ||
      !isHistoryEntries(items.entries) ||
      !Array.isArray(items.samples) ||
      items.entries.length === 0 ||
      items.entries.length > batch.length ||
      items.samples.length !== items.entries.length ||
      !items.samples.every((sample) => isSample(sample, deviceId, source)) ||
      items.entries.some(
        (entry, index) => entryId(entry) !== entryId(batch[index]),
      )
    )
      throw new Error("履歴データの形式が正しくありません。");
    const samples = items.samples as Sample[];
    items.entries.forEach((entry, index) => {
      readings.set(entryId(entry), samples[index]);
    });
    missing.splice(0, items.entries.length);
  }

  const latest = page.latest_entry
    ? readings.get(entryId(page.latest_entry))!
    : null;
  const serverTime =
    response.headers.get("X-Server-Time") ??
    response.headers.get("Date") ??
    undefined;
  recordServerTime(serverTime);
  return {
    ...previous,
    latest,
    server_time: serverTime,
    stale: isMeasurementStale(latest, serverTime),
    history:
      page.unchanged === true
        ? previous.history
        : entries.map((entry) => readings.get(entryId(entry))!),
    history_limited: page.history_limited,
    history_entries: entries,
    history_latest_entry: page.latest_entry,
  };
}

export async function fetchHistoryDashboard(
  source: Source,
  signal: AbortSignal,
  start: string,
  end: string,
  options: HistoryOptions = {},
): Promise<Dashboard> {
  const url = dashboardUrl("/api/v1/history", source);
  const invalidPeriod = start && end && start > end;
  const { previous, onFirstPage } = options;
  if (!invalidPeriod) {
    if (start) url.searchParams.set("start", start);
    if (end) url.searchParams.set("end", end);
  }
  if (
    !invalidPeriod &&
    globalThis.crypto?.subtle &&
    previous?.device_id === deviceId &&
    previous.source === source &&
    !previous.history_pending &&
    previous?.history_entries &&
    previous.history_entries.length === previous.history.length
  ) {
    const delta = await fetchHistoryChanges(
      url,
      signal,
      source,
      previous,
      previous.history_entries,
    );
    if (delta) return delta;
  }
  const history: Sample[] = [];
  let historyEntries: HistoryEntry[] | undefined = [];
  let latestEntry: HistoryEntry | null | undefined;
  const cursors = new Set<string>();
  let latest: Sample | null = null;
  let serverTime: string | undefined;
  let next: string | null = null;

  function latestStatus() {
    return {
      latest,
      server_time: serverTime,
      stale: isMeasurementStale(latest, serverTime),
    };
  }

  function snapshot(pending = false): Dashboard {
    return {
      device_id: deviceId,
      source,
      ...latestStatus(),
      history: invalidPeriod ? [] : history.toReversed(),
      candidates: [],
      sensor_states: {},
      history_limited: false,
      history_pending: pending,
      history_entries: pending ? undefined : historyEntries?.toReversed(),
      history_latest_entry: pending ? undefined : latestEntry,
    };
  }

  const allowLegacy = process.env.NEXT_PUBLIC_ENVIRONMENT !== "production";
  do {
    if (next) {
      url.searchParams.set("cursor", next);
    }
    const response = await fetchDashboardJson(
      url,
      signal,
      "履歴",
      !next && allowLegacy,
    );
    if (response === legacyHistory) return fetchDashboard(source, signal, true);
    const page = response.data;
    if (
      !isRecord(page) ||
      (page.latest !== null && !isSample(page.latest, deviceId, source))
    )
      throw new Error("履歴データの形式が正しくありません。");
    const first = !next;
    if (first) {
      latest = page.latest;
      if (page.latest_entry === null || isHistoryEntry(page.latest_entry))
        latestEntry = page.latest_entry;
      serverTime =
        response.headers.get("X-Server-Time") ??
        response.headers.get("Date") ??
        undefined;
      recordServerTime(serverTime);
    }
    if (
      !Array.isArray(page.samples) ||
      !page.samples.every((sample) => isSample(sample, deviceId, source)) ||
      (page.next !== null && typeof page.next !== "string")
    ) {
      throw new Error("履歴データの形式が正しくありません。");
    }
    history.push(...(page.samples as Sample[]));
    if (
      historyEntries &&
      isHistoryEntries(page.entries) &&
      page.entries.length === page.samples.length
    )
      historyEntries.push(...page.entries);
    else historyEntries = undefined;
    next = page.next as string | null;
    if (next && (cursors.has(next) || page.samples.length === 0))
      throw new Error("履歴のページ取得に失敗しました。");
    if (next) cursors.add(next);
    if (first && next && !previous && !invalidPeriod && !signal.aborted)
      onFirstPage?.(snapshot(true));
  } while (next && !invalidPeriod);
  return snapshot();
}
