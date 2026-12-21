"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatTime, formatValue } from "../lib/dashboard";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastHour,
  weatherForCode,
  type WeatherCurrent,
  type WeatherHour,
  type WeatherForecast as Forecast,
} from "../lib/weather";
import styles from "./weather-forecast.module.css";
import { LoadingStatus, Skeleton } from "./skeleton";

const refreshMilliseconds = 30 * 60_000;
const retryMilliseconds = 60_000;

export function WeatherForecast() {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timeout: number | undefined;

    async function load() {
      let next = retryMilliseconds;
      try {
        const result = await fetchWeather(controller.signal);
        if (!controller.signal.aborted) {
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
    };
  }, []);

  return (
    <section className="section" aria-labelledby="weather-heading">
      <div className="section-heading">
        <div>
          <h2 id="weather-heading">気象情報</h2>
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
            aria-label="気象予報の出典"
          >
            出典
          </Link>
        </div>
      </div>
      {error || forecast?.status === "unavailable" ? (
        <p className="empty" role="status">
          気象予報を取得できませんでした。自動で再試行します。
        </p>
      ) : forecast ? (
        <>
          <div className={styles.subsection}>
            <h3>
              {forecast.status === "stale"
                ? "前回の気象状況"
                : "現在の気象状況"}
            </h3>
            {forecast.current ? (
              <CurrentWeather current={forecast.current} />
            ) : (
              <p className="empty">周辺の気象状況を取得できませんでした。</p>
            )}
          </div>
          <div className={styles.subsection}>
            <h3>24時間予報</h3>
            {forecast.hours?.length ? (
              <HourlyWeather hours={forecast.hours} />
            ) : (
              <p className="empty">時間別の予報を取得できませんでした。</p>
            )}
          </div>
          <div className={styles.subsection}>
            <h3>週間気象予報</h3>
            <ul
              className={styles.days}
              aria-label="日別の気象予報（横にスクロールできます）"
              tabIndex={0}
            >
              {forecast.days.map((day) => {
                const weather = weatherForCode(day.weather_code);
                return (
                  <li key={day.date} className={styles.day}>
                    <time dateTime={day.date}>
                      {formatForecastDate(day.date)}
                    </time>
                    <span className={styles.icon} aria-hidden="true">
                      {weather.icon}
                    </span>
                    <p className={styles.condition}>{weather.label}</p>
                    <dl className={styles.temperatures}>
                      <div>
                        <dt>最高</dt>
                        <dd className={styles.high}>
                          {formatValue(day.temperature_max_c)}
                          <span>℃</span>
                        </dd>
                      </div>
                      <div>
                        <dt>最低</dt>
                        <dd className={styles.low}>
                          {formatValue(day.temperature_min_c)}
                          <span>℃</span>
                        </dd>
                      </div>
                    </dl>
                    <dl className={styles.metrics}>
                      <div>
                        <dt>予想降雪量</dt>
                        <dd>
                          {formatValue(day.snowfall_cm)} <span>cm</span>
                        </dd>
                      </div>
                      <div>
                        <dt>降水確率最大</dt>
                        <dd>
                          {formatValue(day.precipitation_probability_percent)}{" "}
                          <span>%</span>
                        </dd>
                      </div>
                      <div>
                        <dt>最大瞬間風速</dt>
                        <dd>
                          {formatValue(day.wind_gust_max_m_s)} <span>m/s</span>
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      ) : (
        <WeatherForecastSkeleton />
      )}
    </section>
  );
}

function WeatherForecastSkeleton() {
  return (
    <>
      <LoadingStatus>気象予報を読み込んでいます…</LoadingStatus>
      <div className={styles.subsection} aria-hidden="true">
        <h3>現在の気象状況</h3>
        <div className={styles.current}>
          <div className={styles.currentMain}>
            <Skeleton width={44} height={44} />
            <div>
              <p className={styles.currentCondition}>
                <Skeleton width={56} height={14} />
              </p>
              <p className={styles.currentTemperature}>
                <Skeleton width={84} height={30} />
              </p>
            </div>
          </div>
          <dl className={styles.currentMetrics}>
            {[0, 1].map((metric) => (
              <div key={metric}>
                <dt>
                  <Skeleton width={56} height={12} />
                </dt>
                <dd>
                  <Skeleton width={72} height={20} />
                </dd>
              </div>
            ))}
          </dl>
          <p className={styles.currentNote}>
            <Skeleton width={160} height={12} />
          </p>
        </div>
      </div>
      <div className={styles.subsection} aria-hidden="true">
        <h3>24時間予報</h3>
        <ForecastCardsSkeleton hourly />
      </div>
      <div className={styles.subsection} aria-hidden="true">
        <h3>週間気象予報</h3>
        <ForecastCardsSkeleton hourly={false} />
      </div>
    </>
  );
}

function ForecastCardsSkeleton({ hourly }: { hourly: boolean }) {
  return (
    <ul
      className={`${styles.days} ${hourly ? styles.hours : ""}`}
      aria-hidden="true"
    >
      {Array.from({ length: hourly ? 24 : 7 }, (_, index) => (
        <li key={index} className={styles.day}>
          {hourly && (
            <div className={styles.hourDate}>
              <Skeleton width={40} height={12} />
            </div>
          )}
          <Skeleton width={hourly ? 86 : 64} height={16} />
          <div className={styles.icon}>
            <Skeleton width={34} height={34} />
          </div>
          <p className={styles.condition}>
            <Skeleton width={52} height={13} />
          </p>
          {!hourly && (
            <dl className={styles.temperatures}>
              {[0, 1].map((temperature) => (
                <div key={temperature}>
                  <dt>
                    <Skeleton width={28} height={11} />
                  </dt>
                  <dd>
                    <Skeleton width={36} height={18} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <dl className={styles.metrics}>
            {Array.from({ length: hourly ? 4 : 3 }, (_, metric) => (
              <div key={metric}>
                <dt>
                  <Skeleton width={64} height={11} />
                </dt>
                <dd>
                  <Skeleton width={48} height={18} />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

function CurrentWeather({ current }: { current: WeatherCurrent }) {
  const weather = weatherForCode(current.weather_code);
  return (
    <div className={styles.current}>
      <div className={styles.currentMain}>
        <span className={styles.currentIcon} aria-hidden="true">
          {weather.icon}
        </span>
        <div>
          <p className={styles.currentCondition}>{weather.label}</p>
          <p className={styles.currentTemperature}>
            {formatValue(current.temperature_c)}
            <span>℃</span>
          </p>
        </div>
      </div>
      <dl className={styles.currentMetrics}>
        <div>
          <dt>風速</dt>
          <dd>
            {formatValue(current.wind_speed_m_s)} <span>m/s</span>
          </dd>
        </div>
        <div>
          <dt>瞬間風速</dt>
          <dd>
            {formatValue(current.wind_gust_m_s)} <span>m/s</span>
          </dd>
        </div>
      </dl>
      <p className={styles.currentNote}>
        <time dateTime={current.time}>{formatTime(current.time)}</time>{" "}
        の気象モデル推定値
      </p>
    </div>
  );
}

function HourlyWeather({ hours }: { hours: WeatherHour[] }) {
  return (
    <ul
      className={`${styles.days} ${styles.hours}`}
      aria-label="時間別の気象予報（横にスクロールできます）"
      tabIndex={0}
    >
      {hours.map((hour) => {
        const weather = weatherForCode(hour.weather_code);
        const { date, range } = formatForecastHour(hour.time);
        return (
          <li key={hour.time} className={styles.day}>
            <time dateTime={hour.time}>
              <span className={styles.hourDate}>{date}</span>
              {range}
            </time>
            <span className={styles.icon} aria-hidden="true">
              {weather.icon}
            </span>
            <p className={styles.condition}>{weather.label}</p>
            <dl className={styles.metrics}>
              <div>
                <dt>気温</dt>
                <dd>
                  {formatValue(hour.temperature_c)} <span>℃</span>
                </dd>
              </div>
              <div>
                <dt>予想降雪量</dt>
                <dd className={styles.snowAmount}>
                  {formatValue(hour.snowfall_cm)} <span>cm</span>
                </dd>
              </div>
              <div>
                <dt>降水確率</dt>
                <dd>
                  {formatValue(hour.precipitation_probability_percent)}{" "}
                  <span>%</span>
                </dd>
              </div>
              <div>
                <dt>瞬間風速</dt>
                <dd>
                  {formatValue(hour.wind_gust_m_s)} <span>m/s</span>
                </dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
