"use client";

import { useState } from "react";
import { RoofVisual } from "./roof-visual";
import { SnowOutlook } from "./weather-forecast";
import { MeasurementPage, MeasurementStatus } from "./measurement-page";
import { Skeleton } from "./skeleton";
import { useDashboard } from "../lib/use-dashboard";
import type { OutlookRange } from "../lib/weather";
import {
  type Dashboard,
  type Source,
  demoSensors,
  distanceCmMetric,
  formatSensorError,
  formatTime,
  formatValue,
  readValue,
  sensors,
  sensorState,
  series,
  stateLabels,
} from "../lib/dashboard";

export function DashboardPage() {
  const [range, setRange] = useState<OutlookRange>("24h");
  return (
    <MeasurementPage
      page="dashboard"
      renderContent={(source, demo) => (
        <DashboardContent
          source={source}
          demo={demo}
          range={range}
          onRangeChange={setRange}
        />
      )}
    />
  );
}

function DashboardContent({
  source,
  demo,
  range,
  onRangeChange,
}: {
  source: Source;
  demo: { data: Dashboard | null } | null;
  range: OutlookRange;
  onRangeChange: (range: OutlookRange) => void;
}) {
  const recorded = useDashboard(source, undefined, !demo);
  const { data, error, live } = demo
    ? { data: demo.data, error: false, live: false }
    : recorded;
  const disconnected = error && !live;
  const loading = !data && !error;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>屋根雪のようす</h1>
          <p>
            {demo ? "サンプル日時" : "最終計測"}{" "}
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
      <MeasurementStatus data={data} error={error} live={live} />
      <RoofVisual
        data={data}
        source={source}
        disconnected={disconnected}
        demo={!!demo}
      />
      {(data || loading) && (
        <SnapshotFeature data={data} disconnected={disconnected} />
      )}
      <SnowOutlook
        range={range}
        onRangeChange={onRangeChange}
        sampleAt={demo ? (demo.data?.server_time ?? null) : undefined}
      />
      {(data || loading) && (
        <section className="section" aria-labelledby="sensors-heading">
          <div className="section-heading">
            <div>
              <h2 id="sensors-heading">現在の計測値</h2>
              <p>全7系統の計測値と状態</p>
            </div>
            {(data?.stale || disconnected) && (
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
            {(demo ? demoSensors : sensors).map((sensor) => {
              const state = data ? sensorState(data, sensor.id, !!demo) : null;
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
                                      !!demo,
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
                  {sensor.note && !demo && (
                    <p className="sensor-note">{sensor.note}</p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

const highlights = [
  ...series.filter(({ sensor }) => sensor === "am2302"),
  { ...distanceCmMetric, sensor: "hc_sr04", label: "超音波距離" },
];

function SnapshotFeature({
  data,
  disconnected,
}: {
  data: Dashboard | null;
  disconnected: boolean;
}) {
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
                      metric.digits,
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
