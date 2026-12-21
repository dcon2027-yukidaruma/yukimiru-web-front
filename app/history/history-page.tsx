"use client";

import { useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { Table } from "@openameba/spindle-ui/Table";
import { MeasurementPage, MeasurementStatus } from "../measurement-page";
import {
  formatValue,
  series,
  stateLabels,
  type Dashboard,
  type SensorState,
  type Source,
} from "../../lib/dashboard";
import { formatHistoryTime, historyRecords } from "../../lib/history";
import { useDashboard } from "../../lib/use-dashboard";
import styles from "./history.module.css";

const pageSize = 25;

export function HistoryPage() {
  return <MeasurementPage page="history" Content={HistoryContent} />;
}

function HistoryContent({ source }: { source: Source }) {
  const { data, error } = useDashboard(source);
  return (
    <>
      <div className="page-heading">
        <h1>計測の履歴</h1>
      </div>
      <MeasurementStatus data={data} error={error} />
      {data && (
        <>
          {(data.stale || error) && (
            <p className={styles.stale}>
              最新データの取得状況を確認してください。
            </p>
          )}
          <History data={data} />
        </>
      )}
    </>
  );
}

export function History({ data }: { data: Dashboard }) {
  const [selected, setSelected] = useState(series[0].id);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [filter, setFilter] = useState<"all" | SensorState>("all");
  const [page, setPage] = useState(0);
  const item = series.find(({ id }) => id === selected)!;
  const points = historyRecords(
    data.history,
    item.sensor,
    item.key,
    start,
    end,
  );
  const allPoints = historyRecords(data.history, item.sensor, item.key, "", "");
  const values = points.flatMap((point) =>
    point.value === null ? [] : [point.value],
  );
  const min = Math.min(...values);
  const max = Math.max(...values);
  const flat = max === min;
  const extent = max - min;
  const startTime = Date.parse(points[0]?.date ?? "");
  const timeRange = Date.parse(points.at(-1)?.date ?? "") - startTime;
  const filtered = points
    .filter((point) => filter === "all" || point.state === filter)
    .reverse();
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const pageStart = currentPage * pageSize;
  const visible = filtered.slice(pageStart, pageStart + pageSize);
  const invalidPeriod = !!start && !!end && start > end;

  function plot(index: number, value: number) {
    return [
      timeRange > 0
        ? 30 + ((Date.parse(points[index].date) - startTime) / timeRange) * 540
        : 300,
      flat ? 90 : 150 - ((value - min) / extent) * 120,
    ];
  }

  return (
    <div className={styles.history}>
      <p className={styles.range}>
        取得済み {allPoints.length}件（最新1,000件まで）
        {allPoints.length > 0 && (
          <span>
            {formatHistoryTime(allPoints[0].date)} –{" "}
            {formatHistoryTime(allPoints.at(-1)!.date)}
          </span>
        )}
      </p>
      <section className="section" aria-labelledby="history-chart-heading">
        <div className="section-heading">
          <h2 id="history-chart-heading">計測値の推移</h2>
        </div>
        <div className={styles.filters}>
          <label className={styles.metric}>
            グラフの項目
            <select
              value={selected}
              onChange={(event) => {
                setSelected(event.target.value);
                setPage(0);
              }}
            >
              {series.map((metric) => (
                <option key={metric.id} value={metric.id}>
                  {metric.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            開始日
            <input
              type="date"
              value={start}
              onChange={(event) => {
                setStart(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <label>
            終了日
            <input
              type="date"
              value={end}
              onChange={(event) => {
                setEnd(event.target.value);
                setPage(0);
              }}
            />
          </label>
          {(start || end) && (
            <Button
              variant="outlined"
              size="medium"
              onClick={() => {
                setStart("");
                setEnd("");
                setPage(0);
              }}
            >
              期間を解除
            </Button>
          )}
        </div>
        {invalidPeriod && (
          <p role="alert" className={styles.stale}>
            開始日は終了日以前に設定してください。
          </p>
        )}
        <ul className={styles.summary} aria-label="計測の集計">
          <li>
            有効な計測値
            <strong>
              {values.length}
              <small>件</small>
            </strong>
          </li>
          <li>
            取得できなかった計測値
            <strong>
              {points.length - values.length}
              <small>件</small>
            </strong>
          </li>
          <li>
            最小値
            <strong>
              {formatValue(values.length ? min : null, item.digits)}
              {values.length > 0 && <small>{item.unit}</small>}
            </strong>
          </li>
          <li>
            最大値
            <strong>
              {formatValue(values.length ? max : null, item.digits)}
              {values.length > 0 && <small>{item.unit}</small>}
            </strong>
          </li>
        </ul>
        <div className="chart">
          <div className="chart-title">
            <h3>{item.title}</h3>
            <span>{item.unit}</span>
          </div>
          {values.length > 0 ? (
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
                  <line
                    x1="30"
                    y1="30"
                    x2="570"
                    y2="30"
                    className="grid-line"
                  />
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
                    const [nextX, nextY] =
                      next?.value != null
                        ? plot(index + 1, next.value)
                        : [x, y];
                    return (
                      <g key={`${point.date}-${index}`}>
                        {next?.value != null && (
                          <line
                            x1={x}
                            y1={y}
                            x2={nextX}
                            y2={nextY}
                            className="plot-line"
                          />
                        )}
                        <circle
                          cx={x}
                          cy={y}
                          r={points.length > 100 ? 1.5 : 4}
                          className="plot-dot"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div className="time-axis">
                <span>{formatHistoryTime(points[0].date)}</span>
                <span>{formatHistoryTime(points.at(-1)!.date)}</span>
              </div>
            </>
          ) : (
            <p className="empty">表示できる履歴がありません。</p>
          )}
        </div>
      </section>
      <section className="section" aria-labelledby="history-records-heading">
        <div className="section-heading">
          <h2 id="history-records-heading">記録の一覧</h2>
          <label className={styles.stateFilter}>
            状態
            <select
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value as typeof filter);
                setPage(0);
              }}
            >
              <option value="all">すべて</option>
              {Object.entries(stateLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={styles.table}>
          <Table.Frame borderTypes={["horizontal"]} rounded striped>
            <Table.Header>
              <Table.Row>
                <Table.Head scope="col">計測日時</Table.Head>
                <Table.Head scope="col">値（{item.unit}）</Table.Head>
                <Table.Head scope="col">取得状態</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {visible.map((point, index) => (
                <Table.Row key={`${point.date}-${index}`}>
                  <Table.Cell>
                    <time dateTime={point.date}>
                      {formatHistoryTime(point.date)}
                    </time>
                  </Table.Cell>
                  <Table.Cell>
                    {formatValue(point.value, item.digits)}
                  </Table.Cell>
                  <Table.Cell>
                    <span className={`badge ${point.state}`}>
                      {stateLabels[point.state]}
                    </span>
                    {point.error && (
                      <p className={styles.error}>{point.error}</p>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Frame>
          {visible.length === 0 && (
            <p className="empty">該当する記録がありません。</p>
          )}
        </div>
        {filtered.length > 0 && (
          <div className={styles.pagination}>
            <Button
              variant="outlined"
              size="medium"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              前へ
            </Button>
            <span aria-live="polite">
              {pageStart + 1}–{pageStart + visible.length} / {filtered.length}件
            </span>
            <Button
              variant="outlined"
              size="medium"
              disabled={currentPage + 1 === pages}
              onClick={() => setPage(currentPage + 1)}
            >
              次へ
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
