"use client";

import { useState } from "react";
import { Icon } from "@openameba/spindle-ui";
import { RoofVisual } from "./roof-visual";
import { WeatherForecast } from "./weather-forecast";
import { MeasurementPage, MeasurementStatus } from "./measurement-page";
import { Skeleton } from "./skeleton";
import { useDashboard } from "../lib/use-dashboard";
import {
  type Dashboard,
  type Source,
  formatSensorError,
  formatTime,
  formatValue,
  readValue,
  sensors,
  sensorState,
  stateLabels,
} from "../lib/dashboard";

export function DashboardPage() {
  return <MeasurementPage page="dashboard" Content={DashboardContent} />;
}

function DashboardContent({ source }: { source: Source }) {
  const { data, error } = useDashboard(source);
  const loading = !data && !error;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>屋根雪のようす</h1>
          <p>
            最終計測{" "}
            <strong>
              {loading ? (
                <Skeleton width="12em" />
              ) : data?.latest ? (
                formatTime(data.latest.observed_at)
              ) : (
                "未取得"
              )}
            </strong>
          </p>
        </div>
      </div>
      <MeasurementStatus data={data} error={error} />
      <RoofVisual data={data} source={source} disconnected={error} />
      {(data || loading) && (
        <SnapshotFeature data={data} disconnected={error} />
      )}
      <WeatherForecast />
      {(data || loading) && (
        <>
          {data ? (
            <CandidateSection data={data} disconnected={error} />
          ) : (
            <CandidateSkeleton />
          )}
          <section className="section" aria-labelledby="sensors-heading">
            <div className="section-heading">
              <div>
                <h2 id="sensors-heading">現在の計測値</h2>
                <p>全7系統の計測値と状態</p>
              </div>
              {(data?.stale || error) && (
                <span className="badge warning">更新なし・要確認</span>
              )}
            </div>
            {data && !data.latest && (
              <p className="empty">
                まだ計測データがありません。Raspberry
                Piまたはエミュレーターからデータを送信してください。
              </p>
            )}
            <div className="sensor-grid">
              {sensors.map((sensor) => {
                const state = data ? sensorState(data, sensor.id) : null;
                const reading = data?.latest?.readings[sensor.id];
                return (
                  <article key={sensor.id} className="sensor-card">
                    <div className="sensor-heading">
                      <h3>{sensor.name}</h3>
                      {state ? (
                        <span className={`badge ${state}`}>
                          {stateLabels[state]}
                        </span>
                      ) : (
                        <Skeleton width={56} height={22} />
                      )}
                    </div>
                    <dl className="metrics">
                      {sensor.metrics.map((metric) => (
                        <div key={metric.key}>
                          <dt>{metric.label}</dt>
                          <dd>
                            {data ? (
                              <>
                                {formatValue(
                                  state === "ok" || state === "uncalibrated"
                                    ? readValue(
                                        data.latest,
                                        sensor.id,
                                        metric.key,
                                      )
                                    : null,
                                  metric.digits,
                                )}{" "}
                                <span>{metric.unit}</span>
                              </>
                            ) : (
                              <Skeleton width="3em" />
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {reading?.error && (
                      <p className="sensor-error">
                        {formatSensorError(sensor.id, reading.error)}
                      </p>
                    )}
                    {sensor.note && (
                      <p className="sensor-note">{sensor.note}</p>
                    )}
                  </article>
                );
              })}
            </div>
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
  data: Dashboard | null;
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
          const state = data ? sensorState(data, metric.sensor) : null;
          return (
            <div key={metric.key}>
              <dt>{metric.label}</dt>
              <dd>
                {data ? (
                  <>
                    {formatValue(
                      state === "ok" || state === "uncalibrated"
                        ? readValue(data.latest, metric.sensor, metric.key)
                        : null,
                    )}
                    <span>{metric.unit}</span>
                  </>
                ) : (
                  <Skeleton width="2.8em" />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {(data?.stale || disconnected) && (
        <p className="feature-caption">前回の計測値です。</p>
      )}
    </div>
  );
}

function CandidateSkeleton() {
  return (
    <section
      className="section candidate-panel"
      aria-labelledby="candidate-heading"
    >
      <div className="section-heading">
        <h2 id="candidate-heading">除雪候補日</h2>
      </div>
      <ul className="candidate-list" aria-hidden="true">
        {Array.from({ length: 7 }, (_, index) => (
          <li key={index}>
            <div className="candidate-day">
              <Skeleton width="70%" />
              <Skeleton width="55%" height={20} />
            </div>
          </li>
        ))}
      </ul>
      <div className="candidate-detail" aria-hidden="true">
        <Skeleton width="90%" />
        <Skeleton width="75%" />
      </div>
    </section>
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
        <h2 id="candidate-heading">除雪候補日</h2>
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
                  <time dateTime={day.date}>
                    {day.date.replaceAll("-", "/")}
                  </time>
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
              {unavailable ? "前回の参考情報（現在は判定不可） " : ""}
              {selected.reason}
            </p>
            <dl>
              <div>
                <dt>不確実性</dt>
                <dd>{selected.uncertainty}</dd>
              </div>
            </dl>
          </div>
        </>
      )}
      <p className="safety-notice">
        <Icon.CautionFill aria-hidden="true" focusable="false" />
        <span>
          <strong>安全性を保証するものではありません。</strong>{" "}
          雪下ろしの際は現地の状況を確認し、2人以上で作業し、命綱とヘルメットを使用してください。
        </span>
      </p>
    </section>
  );
}
