"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { InputLabel } from "@openameba/spindle-ui/Form/InputLabel";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import {
  compareObservationTimes,
  usesRoofProbe,
  formatValue,
  type Source,
} from "../lib/dashboard";
import {
  defaultSnowRemovalThreshold,
  fetchSnowRemovalRecommendation,
  recommendationInputMetrics,
  type SnowRemovalRecommendation as Recommendation,
} from "../lib/snow-removal-recommendation";
import { formatForecastPeriod } from "../lib/weather";
import styles from "./snow-removal-recommendation.module.css";

const statusMessages = {
  candidate: "除雪の候補日時",
  not_reached: "72時間以内に目安へ達しない見込みです。",
  already_reached: "最新の積雪質量がすでに目安に達しています。",
  no_slot: "目安に達する前に完了できる候補枠がありません。",
  unavailable: "必要な入力を確認できないため、提案を保留しています。",
};

const reasonMessages = new Map([
  ["missing_or_invalid_reading", "必要な計測値に欠測または異常があります。"],
  ["uncalibrated_mass", "積雪質量の計測に使うロードセルが未校正です。"],
  [
    "unvalidated_on_real_snow",
    "実雪での精度検証が完了するまで提案を保留します。",
  ],
  ["invalid_reading_interval", "計測間隔が推論に必要な範囲から外れています。"],
  ["stale_readings", "直近の計測値が古いため提案を保留しています。"],
  ["stale_forecast", "取得済みの気象予報が古いため提案を保留しています。"],
  [
    "missing_or_invalid_forecast",
    "72時間分の有効な気象予報がそろっていません。",
  ],
  ["future_forecast", "予報の取得時刻を確認できません。"],
  ["service_unavailable", "推論サービスに接続できませんでした。"],
]);

const measurementTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function SnowRemovalRecommendation({
  source,
  demo,
  observedAt,
}: {
  source: Source;
  demo: boolean;
  observedAt?: string;
}) {
  const replay = source === "simulation" && !demo;
  // Only a new measured sample invalidates the query, not a server clock tick.
  const measuredAt = source === "measured" ? observedAt : undefined;
  return (
    <section className="section" aria-labelledby="snow-recommendation-heading">
      <div className="section-heading">
        <div>
          <h2 id="snow-recommendation-heading">除雪日時の提案（DL試作）</h2>
          <p>
            {demo ? "推薦用の合成データ" : replay ? "再生データ" : "実測データ"}
            {" · 基準時刻から72時間 · 日本時間"}
          </p>
        </div>
        <span className="badge warning">実雪での精度は未検証</span>
      </div>
      {replay ? (
        <p className="empty">再生データでは除雪日時の提案を利用できません。</p>
      ) : (
        <RecommendationQuery
          key={measuredAt ?? source}
          source={source}
          measuredAt={measuredAt}
        />
      )}
    </section>
  );
}

function RecommendationQuery({
  source,
  measuredAt,
}: {
  source: Source;
  measuredAt?: string;
}) {
  const [request, setRequest] = useState({
    threshold: defaultSnowRemovalThreshold,
  });
  const [recommendation, setRecommendation] = useState<
    Recommendation | "error" | "behind" | null
  >(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSnowRemovalRecommendation(source, request.threshold, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        // Live updates can arrive before the corresponding stored sample.
        const behind =
          measuredAt &&
          result.latest &&
          compareObservationTimes(result.latest.observed_at, measuredAt) < 0;
        setRecommendation(behind ? "behind" : result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRecommendation("error");
      });
    return () => controller.abort();
  }, [source, measuredAt, request]);

  function refresh(threshold: number) {
    setRecommendation(null);
    setRequest({ threshold });
  }

  function applyThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("thresholdKg");
    if (input instanceof HTMLInputElement && input.validity.valid) {
      refresh(input.valueAsNumber);
    }
  }

  return (
    <>
      {source === "simulation" && (
        <form className={styles.form} onSubmit={applyThreshold}>
          <div>
            <InputLabel id="snow-recommendation-threshold">
              受け板の積雪質量の目安（kg）
            </InputLabel>
            <TextField
              id="snow-recommendation-threshold"
              name="thresholdKg"
              type="number"
              inputMode="decimal"
              min={0.01}
              max={15}
              step={0.01}
              defaultValue={defaultSnowRemovalThreshold}
              required
            />
          </div>
          <Button type="submit" size="medium" variant="contained">
            目安を適用
          </Button>
        </form>
      )}
      <div className={styles.result}>
        <div role="status" aria-atomic="true">
          {recommendation === null ? (
            <p>除雪日時の提案を読み込んでいます…</p>
          ) : recommendation === "behind" ? (
            <p>最新の計測が提案に反映されていません。</p>
          ) : recommendation === "error" ? (
            <p>除雪日時の提案を取得できませんでした。</p>
          ) : (
            <RecommendationSummary
              recommendation={recommendation}
              threshold={request.threshold}
            />
          )}
        </div>
        {(recommendation === "error" || recommendation === "behind") && (
          <Button
            type="button"
            size="medium"
            variant="outlined"
            onClick={() => refresh(request.threshold)}
          >
            再試行
          </Button>
        )}
      </div>
      {recommendation && typeof recommendation === "object" && (
        <RecommendationDetails
          recommendation={recommendation}
          source={source}
        />
      )}
    </>
  );
}

function WindowLabel({ start, end }: { start: string; end: string }) {
  const { date, range } = formatForecastPeriod(
    Date.parse(start),
    Date.parse(end),
  );
  return (
    <time dateTime={start}>
      {date} {range}
    </time>
  );
}

function RecommendationSummary({
  recommendation,
  threshold,
}: {
  recommendation: Recommendation;
  threshold: number;
}) {
  const {
    reason,
    status,
    candidate,
    weather_reference: reference,
  } = recommendation;
  const message =
    (status === "unavailable" && reason && reasonMessages.get(reason)) ||
    statusMessages[status];

  return (
    <>
      <p>{message}</p>
      {candidate && (
        <strong className={styles.candidate}>
          <WindowLabel {...candidate} />
        </strong>
      )}
      {reference && (
        <p className={styles.reference}>
          天候の参考枠{" "}
          <strong>
            <WindowLabel {...reference} />
          </strong>
        </p>
      )}
      {status !== "unavailable" && (
        <p className={styles.notice}>適用した目安 {threshold.toFixed(2)} kg</p>
      )}
    </>
  );
}

// Previous API versions put the enclosure readings in the outdoor fields.
// Never present them as ambient inputs for this installation.
const roofInputs = recommendationInputMetrics
  .filter(
    ({ key }) => key !== "air_temperature_c" && key !== "humidity_percent",
  )
  .map((metric) =>
    metric.key === "probe_temperature_c"
      ? { ...metric, label: "屋外用プローブ温度" }
      : metric,
  );

function RecommendationDetails({
  recommendation,
  source,
}: {
  recommendation: Recommendation;
  source: Source;
}) {
  const inputs = usesRoofProbe(source)
    ? roofInputs
    : recommendationInputMetrics;
  const { as_of: asOf, latest, slots } = recommendation;
  return (
    <div className={styles.details}>
      {slots.length > 0 && (
        <div>
          <h3>時間帯ごとの推奨度</h3>
          {asOf && (
            <p className={styles.notice}>
              サンプルの基準時刻{" "}
              <time dateTime={asOf}>
                {measurementTime.format(Date.parse(asOf))}
              </time>
            </p>
          )}
          <ul aria-label="時間帯ごとの推奨度" className={styles.slots}>
            {slots.map((slot) => (
              <li key={slot.start}>
                <WindowLabel {...slot} />
                <strong>{slot.score.toFixed(2)}</strong>
                <span>
                  {slot.before_limit
                    ? "目安到達前"
                    : "枠の終了までに目安到達の見込み"}
                </span>
              </li>
            ))}
          </ul>
          <p className={styles.notice}>
            合成データで学習したモデルの推奨度（0〜1）です。実際の除雪作業の安全性は現地で確認してください。
          </p>
        </div>
      )}
      {latest && (
        <div>
          <h3>最新の入力値</h3>
          <time className={styles.notice} dateTime={latest.observed_at}>
            {measurementTime.format(Date.parse(latest.observed_at))}
          </time>
          <dl className={styles.metrics}>
            {inputs.map(({ key, label, unit, digits }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {latest[key] === null
                    ? "未取得"
                    : `${formatValue(latest[key], digits)} ${unit}`}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
