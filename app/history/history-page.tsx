"use client";

import { useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import ChevronDown from "@openameba/spindle-ui/Icon/ChevronDown";
import { Table } from "@openameba/spindle-ui/Table";
import { MeasurementPage, MeasurementStatus } from "../measurement-page";
import { LoadingStatus, Skeleton } from "../skeleton";
import {
  formatSensorError,
  formatValue,
  series,
  stateLabels,
  type Dashboard,
  type SensorState,
  type Source,
} from "../../lib/dashboard";
import {
  formatHistoryDate,
  formatHistoryTime,
  historyRecords,
} from "../../lib/history";
import { useDashboard } from "../../lib/use-dashboard";
import { useHistoryPage } from "../../lib/use-history-page";
import { DatePicker } from "./date-picker";
import { HistoryPagination } from "./history-pagination";
import { HistoryWindowControls, useHistoryWindow } from "./history-window";
import styles from "./history.module.css";

const pageSize = 25;
const allDates = { start: "", end: "" };
type Period = typeof allDates;

export function HistoryPage() {
  return (
    <MeasurementPage
      page="history"
      renderContent={(source) => <HistoryContent source={source} />}
    />
  );
}

function HistoryContent({ source }: { source: Source }) {
  const [period, setPeriod] = useState<Period | null>(null);
  const { data, error } = useDashboard(source, period ?? allDates);
  return (
    <>
      <div className="page-heading">
        <h1>計測の履歴</h1>
      </div>
      {!data?.history_pending && (!period || error) && (
        <MeasurementStatus data={data} error={error} />
      )}
      {!period && !data && !error && <HistorySkeleton />}
      {data && (data.stale || error) && !data.history_pending && (
        <p className={styles.stale}>最新データの取得状況を確認してください。</p>
      )}
      {(data || period) && (
        <History data={data} error={error} onPeriodChange={setPeriod} />
      )}
    </>
  );
}

function HistorySkeleton() {
  return (
    <div className={styles.history} aria-hidden="true">
      <section className="section">
        <div className="section-heading">
          <h2>計測値の推移</h2>
        </div>
        <div className={styles.filters}>
          <div className={`${styles.metric} ${styles.skeletonFilter}`}>
            <Skeleton width={100} height={14} />
            <Skeleton height={48} />
          </div>
          {["start", "end"].map((field) => (
            <div key={field} className={styles.skeletonFilter}>
              <Skeleton width={48} height={14} />
              <Skeleton height={48} />
            </div>
          ))}
        </div>
        <HistoryChartSkeleton />
      </section>
      <section className="section">
        <div className={`section-heading ${styles.recordsHeading}`}>
          <h2>記録の一覧</h2>
          <Skeleton width={112} height={48} />
        </div>
        <div className={styles.table}>
          <Table.Frame borderTypes={["horizontal"]} rounded striped>
            <Table.Header>
              <Table.Row>
                {["計測日時", "値", "取得状態"].map((label) => (
                  <Table.Head scope="col" key={label}>
                    {label}
                  </Table.Head>
                ))}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {Array.from({ length: 6 }, (_, index) => (
                <Table.Row key={index}>
                  <Table.Cell>
                    <Skeleton width="80%" />
                  </Table.Cell>
                  <Table.Cell>
                    <Skeleton width="50%" />
                  </Table.Cell>
                  <Table.Cell>
                    <Skeleton width="65%" />
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Frame>
        </div>
      </section>
    </div>
  );
}

function HistoryChartSkeleton() {
  return (
    <>
      <ul className={styles.summary} aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index}>
            <Skeleton width="70%" height={14} />
            <strong>
              <Skeleton width="3em" />
            </strong>
          </li>
        ))}
      </ul>
      <div className="chart" aria-hidden="true">
        <div className="chart-title">
          <Skeleton width={144} />
          <Skeleton width={32} />
        </div>
        <div className="chart-visual">
          <Skeleton height="var(--chart-height)" />
        </div>
        <div className={`time-axis ${styles.skeletonTimeAxis}`}>
          <Skeleton width={120} />
          <Skeleton width={120} />
        </div>
      </div>
    </>
  );
}

export function History({
  data,
  error = false,
  onPeriodChange,
}: {
  data: Dashboard | null;
  error?: boolean;
  onPeriodChange?: (period: Period) => void;
}) {
  const [selected, setSelected] = useState(series[0].id);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [filter, setFilter] = useState<"all" | SensorState>("all");
  const recordsHeading = useRef<HTMLHeadingElement>(null);
  const { resetPage, getPage } = useHistoryPage();
  const selection = useHistoryWindow(data, start, end, resetPage);
  const { samples, page, onPageChange, pending } = getPage(
    selection.current?.history ?? [],
  );
  const item = series.find(({ id }) => id === selected)!;
  const points = historyRecords(samples, item.sensor, item.key, start, end);
  const filtered = points
    .filter((point) => filter === "all" || point.state === filter)
    .reverse();
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const pageStart = currentPage * pageSize;
  const visible = filtered.slice(pageStart, pageStart + pageSize);
  const invalidPeriod = !!start && !!end && start > end;
  const complete = data && !invalidPeriod && !data.history_pending;
  const [defaultDate] = useState(() =>
    formatHistoryDate(data?.latest?.observed_at ?? new Date().toISOString()),
  );
  const initialDate = data?.latest
    ? formatHistoryDate(data.latest.observed_at)
    : defaultDate;

  return (
    <div className={styles.history}>
      <section className="section" aria-labelledby="history-chart-heading">
        <div className="section-heading">
          <h2 id="history-chart-heading">計測値の推移</h2>
        </div>
        <div className={styles.filters}>
          <label className={styles.metric}>
            グラフの項目
            <span className={styles.selectControl}>
              <select
                value={selected}
                onChange={(event) => {
                  setSelected(event.target.value);
                  resetPage();
                }}
              >
                {series.map((metric) => (
                  <option key={metric.id} value={metric.id}>
                    {metric.title}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" focusable="false" />
            </span>
          </label>
          <DatePicker
            label="開始日"
            value={start}
            initialDate={initialDate}
            onChange={(value) => {
              setStart(value);
              onPeriodChange?.({ start: value, end });
              selection.reset();
            }}
          />
          <DatePicker
            label="終了日"
            value={end}
            initialDate={initialDate}
            onChange={(value) => {
              setEnd(value);
              onPeriodChange?.({ start, end: value });
              selection.reset();
            }}
          />
          {(start || end) && (
            <Button
              variant="outlined"
              size="medium"
              onClick={() => {
                setStart("");
                setEnd("");
                onPeriodChange?.({ start: "", end: "" });
                selection.reset();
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
        {!invalidPeriod && !data && !error && (
          <p role="status">選択した期間の履歴を読み込んでいます…</p>
        )}
        {data?.history_pending &&
          (error ? (
            <p role="status">
              残りの履歴を取得できませんでした。取得できた記録のみ表示しています。
            </p>
          ) : (
            <LoadingStatus>履歴を読み込んでいます…</LoadingStatus>
          ))}
        {complete && (
          <HistoryWindowControls records={points} selection={selection} />
        )}
        {!invalidPeriod && !error && !complete && <HistoryChartSkeleton />}
        {complete && renderChart()}
      </section>
      {data && !invalidPeriod && renderRecords()}
    </div>
  );

  function renderChart() {
    const values = points.flatMap((point) =>
      point.value === null ? [] : [point.value],
    );
    const min = Math.min(...values);
    const max = Math.max(...values);
    const flat = max === min;
    const extent = max - min;
    const startTime = Date.parse(points[0]?.date ?? "");
    const timeRange = Date.parse(points.at(-1)?.date ?? "") - startTime;
    function plot(index: number, value: number) {
      return [
        timeRange > 0
          ? 30 +
            ((Date.parse(points[index].date) - startTime) / timeRange) * 540
          : 300,
        flat ? 90 : 150 - ((value - min) / extent) * 120,
      ];
    }

    return (
      <>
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
                      <g key={point.date}>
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
      </>
    );
  }

  function renderRecords() {
    return (
      <section className="section" aria-labelledby="history-records-heading">
        <div className={`section-heading ${styles.recordsHeading}`}>
          <h2 id="history-records-heading" ref={recordsHeading} tabIndex={-1}>
            記録の一覧
          </h2>
          <label className={styles.stateFilter}>
            状態
            <span className={styles.selectControl}>
              <select
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value as typeof filter);
                  resetPage();
                }}
              >
                <option value="all">すべて</option>
                {Object.entries(stateLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" focusable="false" />
            </span>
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
              {visible.map((point) => (
                <Table.Row key={point.date}>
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
                      <p className={styles.error}>
                        {formatSensorError(item.sensor, point.error)}
                      </p>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Frame>
          {complete && visible.length === 0 && (
            <p className="empty">該当する記録がありません。</p>
          )}
        </div>
        {complete && filtered.length > 0 && (
          <HistoryPagination
            page={currentPage}
            pages={pages}
            start={pageStart + 1}
            end={pageStart + visible.length}
            total={filtered.length}
            onPageChange={onPageChange}
          />
        )}
        <div
          aria-live="polite"
          className={pending ? styles.pagination : undefined}
        >
          {pending && (
            <Button
              variant="outlined"
              size="medium"
              onClick={() => {
                resetPage();
                recordsHeading.current?.focus();
              }}
            >
              最新の記録を反映して先頭へ
            </Button>
          )}
        </div>
      </section>
    );
  }
}
