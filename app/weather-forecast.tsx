"use client";

import { useEffect, useState } from "react";
import { SegmentedControl } from "@openameba/spindle-ui/SegmentedControl";
import { type Dashboard, formatValue } from "../lib/dashboard";
import { PlateExperiment } from "./plate-forecast";
import { createDemoWeather } from "../lib/demo-weather";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastPeriod,
  snowOutlook,
  type OutlookRange,
  type SnowPeriod,
  type WeatherForecast as Forecast,
} from "../lib/weather";
import { LoadingStatus, Skeleton } from "./skeleton";
import styles from "./weather-forecast.module.css";

const refreshMilliseconds = 30 * 60_000;
const retryMilliseconds = 60_000;
const rangeOptions = [
  { id: "24h", label: "24時間" },
  { id: "7d", label: "7日間" },
];

type Outlook = ReturnType<typeof snowOutlook>;

export function SnowOutlook({
  range,
  onRangeChange,
  sampleAt,
  plateData,
}: {
  range: OutlookRange;
  onRangeChange: (range: OutlookRange) => void;
  // Undefined means live weather; null means the sample is still loading.
  sampleAt?: string | null;
  plateData?: Dashboard | null;
}) {
  const demo = sampleAt !== undefined;
  const [liveForecast, setForecast] = useState<Forecast | null>(null);
  const [liveNow, setNow] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    let timeout: number | undefined;
    const clock = window.setInterval(() => setNow(Date.now()), 60_000);

    async function load() {
      let next = retryMilliseconds;
      try {
        const result = await fetchWeather(controller.signal);
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setForecast(result);
          setError(false);
          if (result.status === "fresh") {
            // The API's first hourly interval changes at the top of the hour.
            next = Math.min(
              refreshMilliseconds,
              3_600_000 - (Date.now() % 3_600_000) + 1_000,
            );
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setForecast(null);
          setError(true);
        }
      } finally {
        if (!controller.signal.aborted) timeout = window.setTimeout(load, next);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearInterval(clock);
    };
  }, [demo]);

  const now = sampleAt ? Date.parse(sampleAt) : liveNow;
  const forecast = demo
    ? sampleAt
      ? createDemoWeather(now)
      : null
    : liveForecast;
  const outlook = forecast ? snowOutlook(forecast, now, range) : null;

  return (
    <>
      <section className="section" aria-labelledby="snow-outlook-heading">
        <div className={`section-heading ${styles.heading}`}>
          <div>
            <h2 id="snow-outlook-heading">降雪・除雪の見通し</h2>
            <p>
              <span>{forecast?.location ?? "新潟県長岡市周辺"}</span>
              {" · 気象予報をもとにした目安"}
            </p>
            {forecast?.status === "stale" && (
              <span className="badge warning" role="status">
                前回取得した予報
              </span>
            )}
          </div>
          <div
            className={styles.rangeControl}
            role="group"
            aria-label="表示期間"
          >
            <SegmentedControl
              selectedId={range}
              options={rangeOptions}
              onClick={(_, id) => {
                if (id === "24h" || id === "7d") onRangeChange(id);
              }}
              size="medium"
            />
          </div>
        </div>
        {(!demo && error) || forecast?.status === "unavailable" ? (
          <p className="empty" role="status">
            降雪予測・除雪候補を取得できませんでした。自動で再試行します。
          </p>
        ) : outlook && forecast ? (
          <>
            <OutlookSummary
              outlook={outlook}
              range={range}
              stale={forecast.status === "stale"}
            />
            {range === "24h" ? (
              <HourlyOutlook outlook={outlook} />
            ) : (
              <DailyOutlook outlook={outlook} />
            )}
          </>
        ) : (
          <OutlookSkeleton range={range} />
        )}
      </section>
      {!demo && plateData !== undefined && (
        <PlateExperiment data={plateData} forecast={liveForecast} />
      )}
    </>
  );
}

function amount(value: number | null) {
  return value !== null && value > 0 && value < 0.1
    ? "<0.1"
    : formatValue(value);
}

function PeriodLabel({
  period,
}: {
  period: Pick<SnowPeriod, "start" | "end">;
}) {
  const { date, range } = formatForecastPeriod(period.start, period.end);
  return (
    <time dateTime={new Date(period.start).toISOString()}>
      {date} {range}
    </time>
  );
}

function OutlookSummary({
  outlook,
  range,
  stale,
}: {
  outlook: Outlook;
  range: OutlookRange;
  stale: boolean;
}) {
  const {
    total,
    dailyTotal,
    nextSnow,
    nextSnowDay,
    snowUncertain,
    continues,
    windows,
    nextDay,
  } = outlook;
  const candidate = windows[0];
  return (
    <dl className={styles.summary} aria-label="降雪・除雪の概要">
      <div>
        <dt>予想降雪量</dt>
        <dd className={styles.total}>
          {amount(range === "24h" ? (total?.snowfall ?? null) : dailyTotal)}{" "}
          <span>cm</span>
        </dd>
      </div>
      <div>
        <dt>{snowUncertain ? "確認できる降雪予想" : "最初の降雪予想"}</dt>
        {nextSnow ? (
          <>
            <dd className={styles.dateValue}>
              <PeriodLabel period={nextSnow} />
              {continues && " 以降も降雪"}
            </dd>
            <dd className={styles.snowAmount}>
              {amount(nextSnow.snowfall)} cm
            </dd>
          </>
        ) : nextSnowDay ? (
          <>
            <dd className={styles.dateValue}>
              <time dateTime={nextSnowDay.date}>
                {formatForecastDate(nextSnowDay.date)}
              </time>
            </dd>
            <dd className={styles.snowAmount}>
              {amount(nextSnowDay.snowfall_cm)} cm
            </dd>
          </>
        ) : (
          <dd className={styles.dateValue}>
            {snowUncertain ? "不明" : "降雪なし"}
          </dd>
        )}
      </div>
      <div>
        <dt>次の除雪候補</dt>
        {stale ? (
          <dd className={styles.dateValue}>更新待ち</dd>
        ) : candidate ? (
          <dd className={styles.candidateValue}>
            <PeriodLabel period={candidate} />
          </dd>
        ) : nextDay ? (
          <>
            <dd className={styles.candidateValue}>
              <time dateTime={nextDay.date}>
                {formatForecastDate(nextDay.date)}
              </time>
            </dd>
            <dd className={styles.period}>時間帯未確定</dd>
          </>
        ) : (
          <dd className={styles.dateValue}>
            {snowUncertain ? "不明" : "候補なし"}
          </dd>
        )}
      </div>
    </dl>
  );
}

function HourlyOutlook({ outlook }: { outlook: Outlook }) {
  const { total, periods, incomplete } = outlook;
  const maximum = Math.max(1, ...periods.map((period) => period.snowfall ?? 0));
  if (!total)
    return <p className="empty">時間別の降雪予測を取得できませんでした。</p>;
  return (
    <>
      <p className={styles.chartLabel}>3時間ごとの予想降雪量（cm）</p>
      <ul className={styles.hourChart} aria-label="3時間ごとの予想降雪量">
        {periods.map((period) => {
          const { date, range } = formatForecastPeriod(
            period.start,
            period.end,
          );
          return (
            <li
              key={period.start}
              aria-label={`${date} ${range} ${amount(period.snowfall)} cm`}
            >
              <span className={styles.chartAmount}>
                {amount(period.snowfall)}
              </span>
              <div
                className={`${styles.hourTrack} ${period.snowfall === null ? styles.missing : ""}`}
                aria-hidden="true"
              >
                <span
                  className={styles.snowBar}
                  style={{
                    height: `${((period.snowfall ?? 0) / maximum) * 100}%`,
                  }}
                />
              </div>
              <span className={styles.chartDate}>{date}</span>
              <span className={styles.chartTime}>{range.slice(0, 2)}時</span>
            </li>
          );
        })}
      </ul>
      {incomplete && (
        <p className={styles.period}>一部の時間帯が欠測しています。</p>
      )}
    </>
  );
}

function DailyOutlook({ outlook }: { outlook: Outlook }) {
  const maximum = Math.max(
    1,
    ...outlook.days.map((day) => day.snowfall_cm ?? 0),
  );
  return (
    <div>
      <div className={styles.dailyHeader} aria-hidden="true">
        <span>日付</span>
        <span>予想降雪量</span>
        <span>除雪候補</span>
      </div>
      <ul className={styles.dailyList} aria-label="日別の降雪と除雪候補">
        {outlook.days.map((day) => (
          <li key={day.date}>
            <time dateTime={day.date}>{formatForecastDate(day.date)}</time>
            <div className={styles.dailyAmount}>
              <div
                className={`${styles.dailyTrack} ${day.snowfall_cm === null ? styles.missing : ""}`}
                aria-hidden="true"
              >
                <span
                  className={styles.snowBar}
                  style={{
                    width: `${((day.snowfall_cm ?? 0) / maximum) * 100}%`,
                  }}
                />
              </div>
              <span>{amount(day.snowfall_cm)} cm</span>
            </div>
            <span
              className={`${styles.dayStatus} ${day.candidate ? styles.candidateValue : ""}`}
            >
              {day.windows.length ? (
                <>
                  <span className="visually-hidden">候補あり</span>
                  {day.windows.map((window) => (
                    <span key={window.start} className={styles.dayWindow}>
                      {formatForecastPeriod(
                        window.start,
                        window.end,
                      ).range.replaceAll(":00", "")}
                      時
                    </span>
                  ))}
                </>
              ) : (
                day.status
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OutlookSkeleton({ range }: { range: OutlookRange }) {
  return (
    <>
      <LoadingStatus>降雪・除雪の見通しを読み込んでいます…</LoadingStatus>
      <dl className={styles.summary} aria-hidden="true">
        <div>
          <dt>予想降雪量</dt>
          <dd>
            <Skeleton width={100} height={30} />
          </dd>
        </div>
        <div>
          <dt>最初の降雪予想</dt>
          <dd>
            <Skeleton width="90%" height={22} />
          </dd>
        </div>
        <div>
          <dt>次の除雪候補</dt>
          <dd>
            <Skeleton width="90%" height={22} />
          </dd>
        </div>
      </dl>
      {range === "24h" ? (
        <Skeleton height={105} />
      ) : (
        <ul className={styles.dailyList} aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <li key={index}>
              <Skeleton width={62} />
              <Skeleton width="95%" />
              <Skeleton width={64} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
