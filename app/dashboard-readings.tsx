import {
  type Dashboard,
  type SensorState,
  demoSensors,
  distanceCmMetric,
  formatSensorError,
  formatValue,
  loadCellCapacity,
  readValue,
  sensors,
  sensorState,
  series,
  stateLabels,
} from "../lib/dashboard";
import {
  type LoadCellCalibration,
  type LoadCellCalibrations,
  calibrationForSensor,
  calibratedReadingState,
  loadKg,
} from "../lib/load-cell-calibration";
import { Skeleton } from "./skeleton";

function showsReadingValue(state: SensorState | null) {
  return state === "ok" || state === "uncalibrated";
}

const highlights = [
  ...series.filter(({ sensor }) => sensor === "am2302"),
  { ...distanceCmMetric, sensor: "hc_sr04", label: "超音波距離" },
];

export function ReadingHighlights({
  data,
  showingPreviousReading,
}: {
  data: Dashboard | null;
  showingPreviousReading: boolean;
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
                      showsReadingValue(state)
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
      {showingPreviousReading && (
        <p className="feature-caption">前回の計測値です。</p>
      )}
    </div>
  );
}

export function SensorReadings({
  data,
  demo,
  calibrations,
  showingPreviousReading,
}: {
  data: Dashboard | null;
  demo: boolean;
  calibrations: LoadCellCalibrations;
  showingPreviousReading: boolean;
}) {
  const empty = data && !data.latest;
  return (
    <section className="section" aria-labelledby="sensors-heading">
      <div className="section-heading">
        <div>
          <h2 id="sensors-heading">現在の計測値</h2>
          <p>全7系統の計測値と状態</p>
        </div>
        {showingPreviousReading && (
          <span className="badge warning">更新なし・要確認</span>
        )}
      </div>
      <p
        role="status"
        aria-atomic="true"
        className={empty ? "empty" : undefined}
      >
        {empty &&
          "まだ計測データがありません。Raspberry Piまたはエミュレーターからデータを送信してください。"}
      </p>
      <div className="sensor-grid">
        {(demo ? demoSensors : sensors).map((sensor) => (
          <SensorCard
            key={sensor.id}
            sensor={sensor}
            data={data}
            demo={demo}
            calibration={calibrationForSensor(calibrations, sensor.id)}
          />
        ))}
      </div>
    </section>
  );
}

function SensorCard({
  sensor,
  data,
  demo,
  calibration,
}: {
  sensor: (typeof sensors)[number];
  data: Dashboard | null;
  demo: boolean;
  calibration: LoadCellCalibration | null;
}) {
  const latest = data?.latest ?? null;
  const rawState = data ? sensorState(data, sensor.id, demo) : null;
  const kg =
    calibration && showsReadingValue(rawState)
      ? loadKg(readValue(latest, sensor.id, "counts"), calibration)
      : null;
  const state =
    calibration && rawState ? calibratedReadingState(rawState, kg) : rawState;
  const outOfRange =
    calibration !== null &&
    kg !== null &&
    (kg < 0 || kg > loadCellCapacity[calibration.sensorId]);
  const error = latest?.readings[sensor.id]?.error;

  return (
    <article className="sensor-card">
      <div className="sensor-heading">
        <h3>{sensor.name}</h3>
        {state ? (
          <span className={`badge ${outOfRange ? "warning" : state}`}>
            {outOfRange ? "範囲外" : stateLabels[state]}
          </span>
        ) : (
          <Skeleton width={56} height={22} />
        )}
      </div>
      <dl className="metrics">
        {sensor.metrics.map((metric) => {
          const value = calibration
            ? kg
            : showsReadingValue(state)
              ? readValue(latest, sensor.id, metric.key, demo)
              : null;
          return (
            <div key={metric.key}>
              <dt>{calibration ? "荷重" : metric.label}</dt>
              <dd>
                {data ? (
                  <>
                    {formatValue(value, calibration ? 2 : metric.digits)}{" "}
                    <span>{calibration ? "kg" : metric.unit}</span>
                  </>
                ) : (
                  <Skeleton width="3em" />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {error && (
        <p className="sensor-error">{formatSensorError(sensor.id, error)}</p>
      )}
      {outOfRange && <p className="sensor-note">定格範囲外の換算値です。</p>}
      {sensor.note && !demo && !calibration && (
        <p className="sensor-note">{sensor.note}</p>
      )}
    </article>
  );
}
