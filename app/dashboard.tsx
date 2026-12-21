"use client";

import { useEffect, useState } from "react";
import { Button } from "@openameba/spindle-ui";
import { SegmentedControl } from "@openameba/spindle-ui";
import { Table } from "@openameba/spindle-ui/Table";
import { InlineNotification } from "@openameba/spindle-ui";
import {
  type Dashboard,
  type Source,
  deviceId,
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

export function DashboardPage() {
  const [source, setSource] = useState<Source>("simulation");
  const [theme, setTheme] = useState("system");
  return (
    <div className="shell" data-theme={theme}>
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <header className="site-header">
        <div className="site-nav">
          <a className="brand" href="#main" aria-label="ユキミル 本文">
            <span className="brand-mark" aria-hidden="true">
              ❄
            </span>
            ユキミル
          </a>
          <span className="header-caption">屋根雪モニター</span>
          <label className="theme-control">
            テーマ{" "}
            <select
              value={theme}
              onChange={(event) => setTheme(event.target.value)}
            >
              <option value="system">端末に合わせる</option>
              <option value="light">ライト</option>
              <option value="dark">ダーク</option>
            </select>
          </label>
        </div>
      </header>
      <main id="main" className="content">
        <div className="page-heading">
          <div>
            <h1>屋根雪のようす</h1>
            <p>計測データから、屋根雪の変化を確認できます。</p>
          </div>
          <fieldset className="source-control">
            <legend>データの種類</legend>
            <SegmentedControl
              selectedId={source}
              size="large"
              options={[
                { id: "simulation", label: "デモ・再生" },
                { id: "measured", label: "実測" },
              ]}
              onClick={(_, id) => setSource(id as Source)}
            />
          </fieldset>
        </div>
        <DashboardContent key={source} source={source} />
      </main>
      <footer className="footer">
        <strong>ユキミル</strong>
        <span>屋根雪の計測と可視化・試作版</span>
        <span>時刻は日本標準時（JST）で表示</span>
      </footer>
    </div>
  );
}

function DashboardContent({ source }: { source: Source }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState(false);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    async function load() {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await fetchDashboard(source, controller.signal);
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        inFlight = false;
      }
    }
    void load();
    const interval = window.setInterval(load, refreshMilliseconds);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [source, request]);
  return (
    <>
      <div className="mode-notice" role="status">
        <strong>{sourceLabels[source]}</strong>
        <span>
          {source === "simulation"
            ? "エミュレーターの観測値・再生データです。"
            : "Raspberry Piで計測したデータを表示します。"}
        </span>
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
      <div className="status-bar">
        <span>
          観測地点 <strong>{deviceId}</strong>
        </span>
        <span className="update-time">
          最終計測{" "}
          <strong>
            {data?.latest
              ? `${formatTime(data.latest.observed_at)} JST`
              : "未取得"}
          </strong>
        </span>
        <div className="secondary-button">
          <Button
            variant="outlined"
            size="large"
            onClick={() => setRequest((value) => value + 1)}
          >
            更新する
          </Button>
        </div>
      </div>
      {!data && !error && (
        <p role="status" className="empty">
          データを読み込んでいます…
        </p>
      )}
      {data && (
        <>
          <CandidateSection data={data} disconnected={error} />
          <section className="section" aria-labelledby="sensors-heading">
            <div className="section-heading">
              <div>
                <h2 id="sensors-heading">現在の計測値</h2>
                <p>センサーごとの値と状態</p>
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
                  未連携。候補日のデモは仮定の予報シナリオを使用しています。
                </dd>
              </div>
            </dl>
          </section>
        </>
      )}
    </>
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
  const first = data.candidates[0];
  const commonSource =
    first && data.candidates.every((day) => day.source === first.source);
  const commonUncertainty =
    first &&
    data.candidates.every((day) => day.uncertainty === first.uncertainty);
  return (
    <section className="candidate-panel" aria-labelledby="candidate-heading">
      <div className="section-heading">
        <div>
          <h2 id="candidate-heading">除雪候補日</h2>
          <p>これから7日間の候補・試作</p>
        </div>
        <span className="badge neutral">検証中</span>
      </div>
      <p className="safety-notice">
        <strong>安全性を保証するものではありません。</strong>{" "}
        実際の雪下ろしは現地の状況と専門家の判断に従ってください。
      </p>
      {unavailable && (
        <p className="empty">新しい計測がないため、判定できません。</p>
      )}
      {!unavailable && data.candidates.length === 0 && (
        <p className="empty">候補日の情報がありません。</p>
      )}
      {!disconnected &&
        data.candidates.length > 0 &&
        (commonSource || commonUncertainty) && (
          <dl className="candidate-context">
            {commonSource && (
              <div>
                <dt>出典（全日共通）</dt>
                <dd>{sourceLabels[first.source] ?? first.source}</dd>
              </div>
            )}
            {commonUncertainty && (
              <div>
                <dt>不確実性（全日共通）</dt>
                <dd>{first.uncertainty}</dd>
              </div>
            )}
          </dl>
        )}
      {!disconnected && data.candidates.length > 0 && (
        <ul className="candidate-list">
          {data.candidates.map((day) => (
            <li key={day.date} className="candidate-day">
              <div className="day-top">
                <time dateTime={day.date}>{day.date}</time>
                <span
                  className={`badge ${!unavailable && day.status === "candidate" ? "possible" : "warning"}`}
                >
                  {!unavailable && day.status === "candidate"
                    ? "候補（試作）"
                    : "判定できません"}
                </span>
              </div>
              <p>{day.reason}</p>
              {(!commonSource || !commonUncertainty) && (
                <dl>
                  {!commonSource && (
                    <div>
                      <dt>出典</dt>
                      <dd>{sourceLabels[day.source] ?? day.source}</dd>
                    </div>
                  )}
                  {!commonUncertainty && (
                    <div>
                      <dt>不確実性</dt>
                      <dd>{day.uncertainty}</dd>
                    </div>
                  )}
                </dl>
              )}
            </li>
          ))}
        </ul>
      )}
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
