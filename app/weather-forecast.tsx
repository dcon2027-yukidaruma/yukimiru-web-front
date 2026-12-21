"use client";

import { useEffect, useState } from "react";
import { Icon } from "@openameba/spindle-ui";
import Link from "next/link";
import { formatTime, formatValue } from "../lib/dashboard";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastPeriod,
  removalConditions,
  snowOutlook,
  type SnowPeriod,
  type WeatherForecast as Forecast,
} from "../lib/weather";
import { LoadingStatus, Skeleton } from "./skeleton";
import styles from "./weather-forecast.module.css";

const refreshMilliseconds = 30 * 60_000;
const retryMilliseconds = 60_000;

type Outlook = ReturnType<typeof snowOutlook>;

export function SnowOutlook() {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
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
          if (result.status === "fresh") next = refreshMilliseconds;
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
  }, []);

  const outlook = forecast ? snowOutlook(forecast, now) : null;

  return (
    <section className="section" aria-labelledby="snow-outlook-heading">
      <div className="section-heading">
        <div>
          <h2 id="snow-outlook-heading">降雪・除雪の見通し</h2>
          <p>{forecast?.location ?? "新潟県長岡市周辺"}</p>
        </div>
        <div className={styles.meta}>
          {forecast?.status === "stale" && (
            <span className="badge warning" role="status">
              前回取得した予報
            </span>
          )}
          {forecast?.fetched_at && (
            <time dateTime={forecast.fetched_at}>
              {formatTime(forecast.fetched_at)} 取得
            </time>
          )}
          <Link
            className="spui-TextLink spui-TextLink--subtle"
            href="/settings/#data-sources"
            aria-label="降雪・除雪の見通しの出典"
          >
            出典
          </Link>
        </div>
      </div>
      {error || forecast?.status === "unavailable" ? (
        <p className="empty" role="status">
          降雪予測・除雪候補を取得できませんでした。自動で再試行します。
        </p>
      ) : outlook && forecast ? (
        <>
          <div className={styles.overview}>
            <Snowfall outlook={outlook} />
            <RemovalCandidates
              outlook={outlook}
              stale={forecast.status === "stale"}
            />
          </div>
          <DailyOutlook outlook={outlook} />
        </>
      ) : (
        <OutlookSkeleton />
      )}
      <p className="safety-notice">
        <Icon.CautionFill aria-hidden="true" focusable="false" />
        <span>
          <strong>
            候補は気象条件の目安です。安全性を保証するものではありません。
          </strong>{" "}
          除雪の必要性は荷重の校正前は判定できません。雪下ろしの際は現地の状況を確認し、2人以上で作業し、命綱とヘルメットを使用してください。
        </span>
      </p>
    </section>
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

function Snowfall({ outlook }: { outlook: Outlook }) {
  const { total, periods, nextSnow, incomplete, snowUncertain } = outlook;
  const maximum = Math.max(1, ...periods.map((period) => period.snowfall ?? 0));
  return (
    <div className={styles.snowfall}>
      <h3>これからの降雪</h3>
      {total ? (
        <>
          <div className={styles.snowSummary}>
            <div>
              <p className={styles.label}>
                {total.end - total.start === 24 * 3_600_000
                  ? "24時間の予想降雪量"
                  : "表示期間の予想降雪量"}
              </p>
              <p className={styles.total}>
                {amount(total.snowfall)} <span>cm</span>
              </p>
              <p className={styles.caption}>
                <PeriodLabel period={total} />
              </p>
            </div>
            <div className={styles.nextSnow}>
              <p className={styles.label}>
                {snowUncertain ? "予報で確認できる降雪" : "最初の降雪予想"}
              </p>
              {nextSnow ? (
                <>
                  <p className={styles.nextTime}>
                    <PeriodLabel period={nextSnow} />
                  </p>
                  <p className={styles.nextAmount}>
                    {amount(nextSnow.snowfall)} cm
                  </p>
                </>
              ) : (
                <p className={styles.nextTime}>
                  {snowUncertain ? "一部欠測・不明" : "予報範囲に降雪なし"}
                </p>
              )}
            </div>
          </div>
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
                  <span className={styles.chartTime}>
                    {range.slice(0, 2)}時
                  </span>
                </li>
              );
            })}
          </ul>
          <p className={styles.caption}>
            現在の時間帯を含む、新たに降る雪の量です。
            {incomplete && "一部の時間帯が欠測しています。"}
          </p>
        </>
      ) : (
        <p className="empty">時間別の降雪予測を取得できませんでした。</p>
      )}
    </div>
  );
}

function RemovalCandidates({
  outlook,
  stale,
}: {
  outlook: Outlook;
  stale: boolean;
}) {
  return (
    <div className={styles.removal}>
      <h3>除雪を検討できそうな時間帯</h3>
      {stale ? (
        <p className={styles.noCandidate}>
          最新の予報が取得できるまで候補を表示できません。
        </p>
      ) : outlook.windows.length ? (
        <ul className={styles.windows} aria-label="除雪候補の時間帯">
          {outlook.windows.slice(0, 1).map((window) => (
            <li key={window.start}>
              <span className={styles.candidateLabel}>
                次の候補（気象条件）
              </span>
              <p className={styles.windowTime}>
                <PeriodLabel period={window} />
              </p>
              <p className={styles.windowReason}>
                降雪 0 cm・降水確率 最大 {formatValue(window.probability)}
                %・瞬間風速 最大 {formatValue(window.gust)} m/s
              </p>
            </li>
          ))}
        </ul>
      ) : outlook.nextDay ? (
        <div className={styles.dayCandidate}>
          <span className={styles.candidateLabel}>日別の候補</span>
          <p className={styles.windowTime}>
            <time dateTime={outlook.nextDay.date}>
              {formatForecastDate(outlook.nextDay.date)}
            </time>
          </p>
          <p className={styles.windowReason}>
            降雪 0 cm・降水確率 最大{" "}
            {formatValue(outlook.nextDay.precipitation_probability_percent)}
            %・最大瞬間風速 {formatValue(outlook.nextDay.wind_gust_max_m_s)} m/s
          </p>
          <p className={styles.caption}>時間帯はまだ判定できません。</p>
        </div>
      ) : (
        <p className={styles.noCandidate}>
          {outlook.periods.length
            ? "今の予報から条件に合う候補は見つかりません。"
            : "時間別の予報がないため候補を判定できません。"}
        </p>
      )}
      <p className={styles.caption}>
        天候から選んだ目安です。作業の可否は現地で確認してください。
      </p>
      <details className={styles.criteria}>
        <summary>候補の条件</summary>
        <p>
          {removalConditions.startHour}〜{removalConditions.endHour}
          時のうち、晴れ・くもり、降雪量0 cm、降水確率
          {removalConditions.probability}%以下、瞬間風速{removalConditions.gust}{" "}
          m/s未満の時間帯を抽出します。日別候補は1日全体の予報に同じ気象条件を適用します。
        </p>
      </details>
    </div>
  );
}

function DailyOutlook({ outlook }: { outlook: Outlook }) {
  const maximum = Math.max(
    1,
    ...outlook.days.map((day) => day.snowfall_cm ?? 0),
  );
  return (
    <div className={styles.daily}>
      <h3>7日間の降雪と除雪候補</h3>
      <div className={styles.dailyHeader} aria-hidden="true">
        <span>日付</span>
        <span>予想降雪量（1日合計）</span>
        <span>除雪の目安</span>
      </div>
      <ul className={styles.dailyList} aria-label="日別の降雪と除雪候補">
        {outlook.days.map((day) => {
          return (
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
                className={`${styles.dayStatus} ${day.candidate ? styles.candidateLabel : ""}`}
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
          );
        })}
      </ul>
      {outlook.nextDay && (
        <p className={styles.caption}>日別候補は時間帯未確定です。</p>
      )}
    </div>
  );
}

function OutlookSkeleton() {
  return (
    <>
      <LoadingStatus>降雪・除雪の見通しを読み込んでいます…</LoadingStatus>
      <div className={styles.overview} aria-hidden="true">
        <div className={styles.snowfall}>
          <h3>これからの降雪</h3>
          <div className={styles.snowSummary}>
            <div>
              <Skeleton width={100} />
              <p className={styles.total}>
                <Skeleton width={100} height={30} />
              </p>
              <Skeleton width="80%" />
            </div>
            <div>
              <Skeleton width={100} />
              <Skeleton width="85%" height={22} />
            </div>
          </div>
          <Skeleton height={105} />
        </div>
        <div className={styles.removal}>
          <h3>除雪を検討できそうな時間帯</h3>
          <Skeleton width="65%" height={24} />
          <Skeleton width="90%" />
        </div>
      </div>
      <div className={styles.daily} aria-hidden="true">
        <h3>7日間の降雪と除雪候補</h3>
        <ul className={styles.dailyList}>
          {Array.from({ length: 7 }, (_, index) => (
            <li key={index}>
              <Skeleton width={62} />
              <Skeleton width="95%" />
              <Skeleton width={64} />
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
