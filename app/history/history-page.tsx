"use client";

import { useMemo, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import ChevronDown from "@openameba/spindle-ui/Icon/ChevronDown";
import { Table } from "@openameba/spindle-ui/Table";
import { MeasurementPage, MeasurementStatus } from "../measurement-page";
import { LoadingStatus, Skeleton } from "../skeleton";
import {
  demoSeries,
  formatSensorError,
  formatValue,
  series,
  roofSeries,
  usesRoofProbe,
  stateLabels,
  type Dashboard,
  type Source,
} from "../../lib/dashboard";
import {
  calibratedHistoryRecord,
  formatHistoryDate,
  formatHistoryTime,
  historyRecords,
} from "../../lib/history";
import { useDashboard } from "../../lib/use-dashboard";
import { useMeasuredLoadCalibrations } from "../../lib/load-cell-calibration-storage";
import {
  calibrationForMetric,
  calibratedStateFilter,
  emptyLoadCellCalibrations,
  loadKg,
  type LoadCellCalibrations,
} from "../../lib/load-cell-calibration";
import { useHistoryPage } from "../../lib/use-history-page";
import { useHistoryView, type HistorySelection } from "../../lib/history-view";
import { DatePicker } from "./date-picker";
import { HistoryChart } from "./history-chart";
import { HistoryPagination } from "./history-pagination";
import styles from "./history.module.css";

const pageSize = 25;
const allDates = { start: "", end: "" };
type Period = typeof allDates;

const initialSelection: HistorySelection = {
  metric: series[0].id,
  ...allDates,
  state: "all",
};

export function HistoryPage() {
  return (
    <MeasurementPage
      page="history"
      renderContent={(source, demo) =>
        demo ? (
          <HistoryContent source={source} demo={demo} />
        ) : (
          <BoundedHistoryContent source={source} />
        )
      }
    />
  );
}

// Used when a local or older API only supports the original history contract.
export function LegacyHistoryPage() {
  return (
    <MeasurementPage
      page="history"
      renderContent={(source, demo) => (
        <HistoryContent source={source} demo={demo} />
      )}
    />
  );
}

function BoundedHistoryContent({ source }: { source: Source }) {
  const metrics = usesRoofProbe(source) ? roofSeries : series;
  const [selection, setSelection] = useState(() => ({
    ...initialSelection,
    metric: metrics[0].id,
  }));
  const loadCalibrations = useMeasuredLoadCalibrations(source);
  const calibration = calibrationForMetric(loadCalibrations, selection.metric);
  const view = useHistoryView(source, {
    ...selection,
    state: calibratedStateFilter(selection.state, calibration),
  });
  const initialized = view.initialized;
  if (view.unsupported) return <HistoryContent source={source} demo={null} />;
  const data = view.data;
  const stale =
    !data?.latest_at ||
    Date.parse(data.server_time) - Date.parse(data.latest_at) > 10 * 60_000;
  return (
    <>
      <div className="page-heading">
        <h1>計測の履歴</h1>
      </div>
      {(!initialized || view.error) && (
        <MeasurementStatus data={data} error={view.error} />
      )}
      {data && (stale || view.error) && (
        <p className={styles.stale}>最新データの取得状況を確認してください。</p>
      )}
      {!initialized && !view.error && !data && <HistorySkeleton />}
      {(initialized || data) && (
        <HistoryPanel
          data={null}
          error={view.error}
          remote={view}
          baseSeries={metrics}
          loadCalibrations={loadCalibrations}
          selection={selection}
          onSelectionChange={(change) =>
            setSelection((previous) => ({ ...previous, ...change }))
          }
        />
      )}
    </>
  );
}

function HistoryContent({
  source,
  demo,
}: {
  source: Source;
  demo: { data: Dashboard | null } | null;
}) {
  const [period, setPeriod] = useState<Period | null>(null);
  const recorded = useDashboard(source, period ?? allDates, !demo);
  const loadCalibrations = useMeasuredLoadCalibrations(source);
  const { data, error } = demo ? { data: demo.data, error: false } : recorded;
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
        <History
          data={data}
          error={error}
          demo={!!demo}
          loadCalibrations={loadCalibrations}
          onPeriodChange={demo ? undefined : setPeriod}
        />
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

type HistoryProps = {
  data: Dashboard | null;
  error?: boolean;
  demo?: boolean;
  loadCalibrations?: LoadCellCalibrations;
};

export function History({
  onPeriodChange,
  ...props
}: HistoryProps & { onPeriodChange?: (period: Period) => void }) {
  const metrics = props.demo
    ? demoSeries
    : usesRoofProbe(props.data?.source, props.data?.device_id)
      ? roofSeries
      : series;
  const [selection, setSelection] = useState(() => ({
    ...initialSelection,
    metric: metrics[0].id,
  }));

  return (
    <HistoryPanel
      {...props}
      baseSeries={metrics}
      selection={selection}
      onSelectionChange={(change) => {
        const next = { ...selection, ...change };
        setSelection(next);
        if (change.start !== undefined || change.end !== undefined) {
          onPeriodChange?.({ start: next.start, end: next.end });
        }
      }}
    />
  );
}

function HistoryPanel({
  data,
  error = false,
  demo = false,
  loadCalibrations = emptyLoadCellCalibrations,
  selection,
  baseSeries,
  onSelectionChange,
  remote,
}: HistoryProps & {
  selection: HistorySelection;
  baseSeries: typeof series;
  onSelectionChange: (change: Partial<HistorySelection>) => void;
  remote?: ReturnType<typeof useHistoryView>;
}) {
  const metrics = useMemo(
    () =>
      demo
        ? demoSeries
        : baseSeries.map((metric) => {
            if (!calibrationForMetric(loadCalibrations, metric.id))
              return metric;
            // Preserve the raw metric ID and key for API queries while using the same
            // calibrated presentation as the sample load cells.
            const loadMetric = demoSeries.find(
              ({ sensor, key }) =>
                sensor === metric.sensor && key === "load_kg",
            )!;
            return {
              ...metric,
              label: loadMetric.label,
              title: loadMetric.title,
              unit: loadMetric.unit,
              digits: loadMetric.digits,
            };
          }),
    [demo, baseSeries, loadCalibrations],
  );
  const { metric: selected, start, end, state: filter } = selection;
  const recordsHeading = useRef<HTMLHeadingElement>(null);
  const { resetPage: resetLegacyPage, getPage } = useHistoryPage();
  const legacy = getPage(data?.history ?? []);
  const { samples } = legacy;
  const page = remote?.data?.page ?? legacy.page;
  const onPageChange = remote?.onPageChange ?? legacy.onPageChange;
  const pending = remote?.pending ?? legacy.pending;
  function changeSelection(change: Partial<HistorySelection>) {
    resetLegacyPage();
    onSelectionChange(change);
  }
  const item = metrics.find(({ id }) => id === selected)!;
  const calibration = demo
    ? null
    : calibrationForMetric(loadCalibrations, item.id);
  const legacyPoints = useMemo(() => {
    const records = historyRecords(
      samples,
      item.sensor,
      item.key,
      start,
      end,
      demo,
    );
    return calibration
      ? records.map((record) => calibratedHistoryRecord(record, calibration))
      : records;
  }, [samples, item, start, end, demo, calibration]);
  const remoteData = remote?.data;
  const apiFilter = calibratedStateFilter(filter, calibration);
  const remoteCounts = remoteData?.buckets.reduce(
    (counts, bucket) => {
      counts.valid += bucket.valid;
      counts.total += bucket.count;
      counts.filtered +=
        apiFilter === "all" ? bucket.count : (bucket.states[apiFilter] ?? 0);
      return counts;
    },
    { valid: 0, total: 0, filtered: 0 },
  );
  const remotePoints =
    remoteData?.buckets.flatMap((bucket) => bucket.points) ?? [];
  const points = remote
    ? calibration
      ? remotePoints.map((point) => ({
          ...point,
          value: loadKg(point.value, calibration),
        }))
      : remotePoints
    : legacyPoints;
  const filtered = legacyPoints
    .filter((point) => filter === "all" || point.state === filter)
    .reverse();
  const total = remote ? (remoteCounts?.filtered ?? 0) : filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const pageStart = currentPage * pageSize;
  const remoteRecords = remote?.data?.records ?? [];
  const visible = remote
    ? calibration
      ? remoteRecords.map((record) =>
          calibratedHistoryRecord(record, calibration),
        )
      : remoteRecords
    : filtered.slice(pageStart, pageStart + pageSize);
  const invalidPeriod = !!start && !!end && start > end;
  const complete =
    !invalidPeriod && (remote ? !!remote.data : data && !data.history_pending);
  const [defaultDate] = useState(() =>
    formatHistoryDate(
      remote?.data?.latest_at ??
        data?.latest?.observed_at ??
        new Date().toISOString(),
    ),
  );
  const latestDate = remote?.data?.latest_at ?? data?.latest?.observed_at;
  const initialDate = latestDate ? formatHistoryDate(latestDate) : defaultDate;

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
                onChange={(event) =>
                  changeSelection({ metric: event.target.value })
                }
              >
                {metrics.map((metric) => (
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
            onChange={(start) => changeSelection({ start })}
          />
          <DatePicker
            label="終了日"
            value={end}
            initialDate={initialDate}
            onChange={(end) => changeSelection({ end })}
          />
          {(start || end) && (
            <Button
              variant="outlined"
              size="medium"
              onClick={() => changeSelection(allDates)}
            >
              期間を解除
            </Button>
          )}
        </div>
        {calibration && (
          <p className={styles.stale}>
            校正前の記録を含め、現在の校正設定で荷重に換算しています。定格範囲外の値も表示します。
          </p>
        )}
        {invalidPeriod && (
          <p role="alert" className={styles.stale}>
            開始日は終了日以前に設定してください。
          </p>
        )}
        {!invalidPeriod && !(remote ? remote.data : data) && !error && (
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
        {!invalidPeriod && !error && !complete && <HistoryChartSkeleton />}
        {complete && (
          <HistoryChart points={points} item={item} counts={remoteCounts} />
        )}
      </section>
      {(remote ? remote.initialized : data) &&
        !invalidPeriod &&
        renderRecords()}
    </div>
  );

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
                onChange={(event) =>
                  changeSelection({
                    state: event.target.value as typeof filter,
                  })
                }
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
        {remote?.loading && (
          <LoadingStatus>記録を読み込んでいます…</LoadingStatus>
        )}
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
        {complete && total > 0 && (
          <HistoryPagination
            page={currentPage}
            pages={pages}
            start={pageStart + 1}
            end={pageStart + visible.length}
            total={total}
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
                if (remote) remote.resetPage();
                else resetLegacyPage();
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
