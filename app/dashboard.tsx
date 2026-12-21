"use client";

import { useEffect, useState } from "react";
import { TextLink } from "@openameba/spindle-ui";
import { UnderlineTab } from "@openameba/spindle-ui/NavigationTab";
import { Table } from "@openameba/spindle-ui/Table";
import { InlineNotification } from "@openameba/spindle-ui";
import { RoofVisual } from "./roof-visual";
import { WeatherForecast } from "./weather-forecast";
import {
  type Dashboard,
  type Source,
  dashboardEventsUrl,
  fetchDashboard,
  formatTime,
  formatValue,
  historyPoints,
  readValue,
  sensors,
  sensorState,
  series,
  sourceLabels,
  stateLabels,
} from "../lib/dashboard";

const refreshMilliseconds = 30_000;

const navigation = [
  { id: "main", label: "概要", icon: "M3 11 12 3l9 8v10h-7v-7h-4v7H3Z" },
  {
    id: "candidate-heading",
    label: "除雪候補日",
    icon: "M4 6h16v15H4ZM4 10h16M8 3v6m8-6v6M8 15h3m2 0h3",
  },
  {
    id: "sensors-heading",
    label: "計測値",
    icon: "M5 5h14v14H5ZM9 1v4m6-4v4m-6 14v4m6-4v4M1 9h4m-4 6h4m14-6h4m-4 6h4M9 12h6m-3-3v6",
  },
  { id: "history-heading", label: "履歴", icon: "M4 3v17h17M7 14l5-5 4 3 5-6" },
];

const sourceOptions = [
  { id: "simulation", label: "デモ・再生" },
  { id: "measured", label: "実測" },
];

export function DashboardPage() {
  const initialSource: Source =
    process.env.NEXT_PUBLIC_ENVIRONMENT === "production"
      ? "measured"
      : "simulation";
  const [source, setSource] = useState<Source>(initialSource);
  const [active, setActive] = useState("main");
  return (
    <div className="shell">
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <header className="site-header">
        <div className="site-nav">
          <a
            className="brand"
            href="#main"
            onClick={() => setActive("main")}
            aria-label="ユキミル 概要"
          >
            <span className="brand-mark" aria-hidden="true">
              ❄
            </span>
            ユキミル
          </a>
          <nav className="site-navigation" aria-label="ダッシュボード内の移動">
            {navigation.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={active === item.id ? "location" : undefined}
                onClick={() => setActive(item.id)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d={item.icon} />
                </svg>
                <span>{item.label}</span>
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main id="main">
        <div
          className="source-tabs"
          role="group"
          aria-label="計測データの切り替え"
        >
          <div className="source-tabs-inner">
            <UnderlineTab
              defaultSelectedId={initialSource}
              options={sourceOptions}
              onClick={(_, id) => setSource(id as Source)}
            />
          </div>
        </div>
        <div
          className="content"
          key={source}
          id={`${source}-tabpanel`}
          role="tabpanel"
          aria-labelledby={source}
        >
          <DashboardContent source={source} />
        </div>
        <div
          id={`${source === "measured" ? "simulation" : "measured"}-tabpanel`}
          role="tabpanel"
          aria-labelledby={source === "measured" ? "simulation" : "measured"}
          hidden
        />
      </main>
    </div>
  );
}

function DashboardContent({ source }: { source: Source }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let queued = false;
    let streamReady = false;
    let interval: number | undefined;
    let events: EventSource | undefined;

    function startFallback() {
      if (interval === undefined && !controller.signal.aborted) {
        interval = window.setInterval(load, refreshMilliseconds);
      }
    }

    function stopFallback() {
      if (interval !== undefined) {
        window.clearInterval(interval);
        interval = undefined;
      }
    }

    async function load() {
      if (controller.signal.aborted) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      try {
        const result = await fetchDashboard(source, controller.signal);
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
          if (streamReady) stopFallback();
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          startFallback();
        }
      } finally {
        inFlight = false;
        if (queued) {
          queued = false;
          void load();
        }
      }
    }
    void load();
    startFallback();
    if (typeof EventSource === "function") {
      try {
        events = new EventSource(dashboardEventsUrl(source));
        events.onmessage = (event) => {
          if (event.data !== "refresh" || controller.signal.aborted) return;
          streamReady = true;
          void load();
        };
        events.onerror = () => {
          streamReady = false;
          startFallback();
        };
      } catch {
        // The periodic refresh continues in environments where SSE cannot start.
      }
    }
    return () => {
      controller.abort();
      events?.close();
      stopFallback();
    };
  }, [source]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>屋根雪のようす</h1>
          <p>
            最終計測{" "}
            <strong>
              {data?.latest
                ? `${formatTime(data.latest.observed_at)} JST`
                : "未取得"}
            </strong>
          </p>
        </div>
      </div>
      {error && (
        <div className="error-notice">
          <InlineNotification.Frame visible variant="error" role="alert">
            <InlineNotification.Text>
              <InlineNotification.Title>
                データを取得できませんでした。
              </InlineNotification.Title>
              <InlineNotification.Description>
                {data
                  ? "前回取得したデータを表示しています。"
                  : "通信環境やサーバーをご確認ください。"}
              </InlineNotification.Description>
            </InlineNotification.Text>
          </InlineNotification.Frame>
        </div>
      )}
      {!data && !error && (
        <p role="status" className="empty">
          データを読み込んでいます…
        </p>
      )}
      <RoofVisual data={data} source={source} disconnected={error} />
      {data && <SnapshotFeature data={data} disconnected={error} />}
      <WeatherForecast />
      {data && (
        <>
          <CandidateSection data={data} disconnected={error} />
          <section className="section" aria-labelledby="sensors-heading">
            <div className="section-heading">
              <div>
                <h2 id="sensors-heading">現在の計測値</h2>
                <p>全7系統の計測値と状態</p>
              </div>
              <span
                className={`badge ${data.stale || error ? "warning" : "neutral"}`}
              >
                {data.stale || error ? "更新なし・要確認" : "データ更新あり"}
              </span>
            </div>
            {!data.latest && (
              <p className="empty">
                まだ計測データがありません。Raspberry
                Piまたはエミュレーターからデータを送信してください。
              </p>
            )}
            <div className="sensor-grid">
              {sensors.map((sensor) => {
                const state = sensorState(data, sensor.id);
                const reading = data.latest?.readings[sensor.id];
                return (
                  <article key={sensor.id} className="sensor-card">
                    <div className="sensor-heading">
                      <div>
                        <h3>{sensor.name}</h3>
                        <p>{sensor.model}</p>
                      </div>
                      <span className={`badge ${state}`}>
                        {stateLabels[state]}
                      </span>
                    </div>
                    <dl className="metrics">
                      {sensor.metrics.map((metric) => (
                        <div key={metric.key}>
                          <dt>{metric.label}</dt>
                          <dd>
                            {formatValue(
                              state === "ok" || state === "uncalibrated"
                                ? readValue(data.latest, sensor.id, metric.key)
                                : null,
                              metric.digits,
                            )}{" "}
                            <span>{metric.unit}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {reading?.error && (
                      <p className="sensor-error">{reading.error}</p>
                    )}
                    {sensor.note && (
                      <p className="sensor-note">{sensor.note}</p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
          <History data={data} />
          <section
            className="provenance section"
            aria-labelledby="source-heading"
          >
            <h2 id="source-heading">データの出典</h2>
            <dl>
              <div>
                <dt>実測</dt>
                <dd>Raspberry Piセンサーから取得した測定値です。</dd>
              </div>
              <div>
                <dt>シミュレーション</dt>
                <dd>エミュレーターまたは再生データです。</dd>
              </div>
              <div>
                <dt>気象観測履歴</dt>
                <dd>未連携</dd>
              </div>
              <div>
                <dt>実際の気象予報</dt>
                <dd>
                  Open-Meteoの長岡市周辺の週間予報です。候補日のデモは仮定の予報シナリオを使用しています。
                </dd>
              </div>
            </dl>
          </section>
        </>
      )}
    </>
  );
}

function SnapshotFeature({
  data,
  disconnected,
}: {
  data: Dashboard;
  disconnected: boolean;
}) {
  const highlights = [
    { sensor: "am2302", key: "temperature_c", label: "気温", unit: "℃" },
    { sensor: "am2302", key: "humidity_percent", label: "湿度", unit: "%" },
    { sensor: "hc_sr04", key: "distance_cm", label: "超音波距離", unit: "cm" },
  ];
  return (
    <div className="feature-shelf" aria-label="主要な最新計測値">
      <dl>
        {highlights.map((metric) => {
          const state = sensorState(data, metric.sensor);
          return (
            <div key={metric.key}>
              <dt>{metric.label}</dt>
              <dd>
                {formatValue(
                  state === "ok" || state === "uncalibrated"
                    ? readValue(data.latest, metric.sensor, metric.key)
                    : null,
                )}
                <span>{metric.unit}</span>
              </dd>
              {metric.sensor === "hc_sr04" && (
                <dd className="feature-note">積雪深の算出は未校正</dd>
              )}
            </div>
          );
        })}
      </dl>
      <p className="feature-caption">
        {data.stale || disconnected ? (
          "前回の計測値です。"
        ) : (
          <TextLink variant="subtle" href="#sensors-heading">
            センサー一覧を見る
          </TextLink>
        )}
      </p>
    </div>
  );
}

function CandidateSection({
  data,
  disconnected,
}: {
  data: Dashboard;
  disconnected: boolean;
}) {
  const unavailable = data.stale || disconnected;
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selected =
    data.candidates.find((day) => day.date === selectedDate) ??
    data.candidates.find((day) => day.status === "candidate") ??
    data.candidates[0];
  return (
    <section
      className="section candidate-panel"
      aria-labelledby="candidate-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="candidate-heading">除雪候補日</h2>
          <p>7日間の候補・試作（日付を選んで理由を確認）</p>
        </div>
        <TextLink variant="subtle" href="#source-heading">
          出典について
        </TextLink>
      </div>
      {unavailable && (
        <p className="empty">新しい計測がないため、判定できません。</p>
      )}
      {!unavailable && !selected && (
        <p className="empty">候補日の情報がありません。</p>
      )}
      {!disconnected && selected && (
        <>
          <ul
            className="candidate-list"
            aria-label="候補日を選ぶ（横にスクロールできます）"
          >
            {data.candidates.map((day) => (
              <li key={day.date}>
                <button
                  className="candidate-day"
                  type="button"
                  aria-pressed={selected.date === day.date}
                  onClick={() => setSelectedDate(day.date)}
                >
                  <time dateTime={day.date}>{day.date}</time>
                  <span
                    className={`badge ${!unavailable && day.status === "candidate" ? "possible" : "warning"}`}
                  >
                    {!unavailable && day.status === "candidate"
                      ? "候補（試作）"
                      : "判定できません"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="candidate-detail" aria-live="polite">
            <p className="candidate-reason">
              <strong>選択日 {selected.date}</strong>
              <span>
                {unavailable ? "前回の参考情報（現在は判定不可） " : ""}
                {selected.reason}
              </span>
            </p>
            <dl>
              <div>
                <dt>出典</dt>
                <dd>{sourceLabels[selected.source] ?? selected.source}</dd>
              </div>
              <div>
                <dt>不確実性</dt>
                <dd>{selected.uncertainty}</dd>
              </div>
            </dl>
          </div>
        </>
      )}
      <p className="safety-notice">
        <strong>安全性を保証するものではありません。</strong>{" "}
        実際の雪下ろしは現地の状況と専門家の判断に従ってください。
      </p>
    </section>
  );
}

function History({ data }: { data: Dashboard }) {
  const [selected, setSelected] = useState(series[0].id);
  const item = series.find(({ id }) => id === selected)!;
  const points = historyPoints(data.history, item.sensor, item.key);
  const values = points.flatMap((point) =>
    point.value === null ? [] : [point.value],
  );
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Leave visual headroom for a flat series.
  const flat = max === min;
  const extent = max - min;
  const startTime = Date.parse(points[0]?.date ?? "");
  const timeRange = Date.parse(points.at(-1)?.date ?? "") - startTime;
  function plot(index: number, value: number) {
    return [
      timeRange > 0
        ? 30 + ((Date.parse(points[index].date) - startTime) / timeRange) * 540
        : 300,
      flat ? 90 : 150 - ((value - min) / extent) * 120,
    ];
  }
  return (
    <section className="section history" aria-labelledby="history-heading">
      <div className="section-heading">
        <div>
          <h2 id="history-heading">計測の履歴</h2>
          <p>{sourceLabels[data.source]}の記録</p>
        </div>
        <label>
          グラフの項目{" "}
          <select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            {series.map((metric) => (
              <option key={metric.id} value={metric.id}>
                {metric.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="chart">
        <div className="chart-title">
          <h3>{item.title}</h3>
          <span>{item.unit}</span>
        </div>
        {values.length ? (
          <>
            <div className="chart-visual">
              <div className={`chart-axis ${flat ? "flat" : ""}`}>
                <span>{formatValue(max, item.digits)}</span>
                {!flat && <span>{formatValue(min, item.digits)}</span>}
              </div>
              <svg
                viewBox="0 0 600 180"
                preserveAspectRatio="none"
                role="img"
                aria-label={`${item.title}の計測値グラフ。欠測は接続しません。`}
              >
                <line x1="30" y1="30" x2="570" y2="30" className="grid-line" />
                <line
                  x1="30"
                  y1="150"
                  x2="570"
                  y2="150"
                  className="grid-line"
                />
                {points.map((point, index) => {
                  const next = points[index + 1];
                  if (point.value === null) return null;
                  const [x, y] = plot(index, point.value);
                  return (
                    <g key={`${point.date}-${index}`}>
                      {next?.value != null && (
                        <line
                          x1={x}
                          y1={y}
                          x2={plot(index + 1, next.value)[0]}
                          y2={plot(index + 1, next.value)[1]}
                          className="plot-line"
                        />
                      )}
                      <circle cx={x} cy={y} r="4" className="plot-dot" />
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="time-axis">
              <span>{formatTime(points[0].date)}</span>
              <span>{formatTime(points[points.length - 1].date)}</span>
            </div>
          </>
        ) : (
          <p className="empty">表示できる履歴がありません。</p>
        )}
        {points.length > 0 && (
          <details className="history-details">
            <summary>記録の一覧を見る（{points.length}件）</summary>
            <Table.Frame borderTypes={["horizontal"]} rounded striped>
              <Table.Header>
                <Table.Row>
                  <Table.Head scope="col">計測日時（JST）</Table.Head>
                  <Table.Head scope="col">値（{item.unit}）</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {points.map((point, index) => (
                  <Table.Row key={`${point.date}-${index}`}>
                    <Table.Cell>{formatTime(point.date)}</Table.Cell>
                    <Table.Cell>
                      {formatValue(point.value, item.digits)}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Frame>
          </details>
        )}
      </div>
    </section>
  );
}
