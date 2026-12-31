"use client";

import { useEffect, useState, type FormEvent } from "react";
import { type Dashboard, formatTime } from "../lib/dashboard";
import { calibrationTimestamp } from "../lib/freshness";
import {
  type PlateProfile,
  plateForecast,
  validProfile,
} from "../lib/plate-forecast";
import type { WeatherForecast } from "../lib/weather";
import styles from "./plate-forecast.module.css";

type Inputs = { data: Dashboard | null; forecast: WeatherForecast | null };
type Settings = PlateProfile & { thresholdKg: number };
const key = "yukimiru:roof-01:central-plate:v1";
const fields = [
  ["zeroCounts", "受け板のみ（counts）"],
  ["loadedCounts", "中央に載せた時（counts）"],
  ["referenceKg", "基準荷重（kg）"],
  ["tareCounts", "現在のゼロ点（counts・任意）"],
  ["thresholdKg", "試算の目安（kg）"],
] as const;

function valid(value: Settings) {
  return (
    validProfile(value) &&
    Number.isFinite(value.thresholdKg) &&
    value.thresholdKg >= 0.01 &&
    value.thresholdKg <= value.referenceKg
  );
}

function jst(ms: number) {
  return formatTime(new Date(ms).toISOString());
}

function Result({ data, forecast, settings }: Inputs & { settings: Settings }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const refresh = () => tick((n) => n + 1);
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const { prediction, massKg, reason } = plateForecast(
    data,
    forecast,
    Date.parse(calibrationTimestamp()),
    settings,
    settings.thresholdKg,
  );
  const verdict = !prediction
    ? "試算を保留"
    : prediction.reachedHour === null
      ? "72時間以内に目安に達しない見込み"
      : prediction.reachedHour === 0
        ? "現在の換算値が目安以上"
        : jst(prediction.start + prediction.reachedHour * 3_600_000) +
          "ごろに目安に達する見込み";
  return (
    <>
      <dl className={styles.metrics}>
        <div>
          <dt>受け板の暫定換算値</dt>
          <dd>
            {massKg === null
              ? "—"
              : Math.abs(massKg) < 0.005 && massKg !== 0
                ? massKg < 0
                  ? "−5〜0 g"
                  : "0〜5 g"
                : `${massKg.toFixed(2)} kg`}
          </dd>
        </div>
        <div>
          <dt>試算の目安</dt>
          <dd>{settings.thresholdKg.toFixed(2)} kg</dd>
        </div>
        <div>
          <dt>72時間の予想降雪量</dt>
          <dd>{prediction ? `${prediction.snowfallCm.toFixed(2)} cm` : "—"}</dd>
        </div>
      </dl>
      <div role="status" className={prediction ? styles.result : styles.hold}>
        <strong>{verdict}</strong>
        {reason && <p>{reason}</p>}
      </div>
      <p className={styles.note}>
        {massKg !== null && data?.latest && (
          <>計測 {formatTime(data.latest.observed_at, "medium")} · </>
        )}
        換算範囲 0〜{settings.referenceKg} kg
        {settings.tareCounts !== undefined && " · ゼロ点を補正済み"}
        {prediction && (
          <>
            <br />
            予報対象 {jst(prediction.start)}〜{jst(prediction.end)}（日本時間）
          </>
        )}
      </p>
    </>
  );
}

export function PlateExperiment({ data, forecast }: Inputs) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (valid(stored)) setSettings(stored);
    } catch {
      setStorageError(true);
    }
  }, []);
  function save(next: Settings | null) {
    setSettings(next);
    setEditing(false);
    setInvalid(false);
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: keyof Settings) => Number(form.get(name) || NaN);
    const next = {
      zeroCounts: value("zeroCounts"),
      loadedCounts: value("loadedCounts"),
      referenceKg: value("referenceKg"),
      tareCounts: form.get("tareCounts") ? value("tareCounts") : undefined,
      thresholdKg: value("thresholdKg"),
    };
    if (!valid(next)) return setInvalid(true);
    save(next);
  }
  async function loadFile(file: File, form: HTMLFormElement) {
    try {
      if (file.size > 4096) throw Error();
      const input = JSON.parse(await file.text());
      if (input.experiment !== "roof-01/hx711_5kg/central-v1" || !valid(input))
        throw Error();
      for (const [name] of fields) {
        const control = form.elements.namedItem(name);
        if (control instanceof HTMLInputElement)
          control.value = String(input[name] ?? "");
      }
      setInvalid(false);
    } catch {
      setInvalid(true);
    }
  }
  return (
    <section
      className="section"
      id="plate-forecast"
      aria-labelledby="plate-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="plate-heading">受け板の荷重予測</h2>
          <p>5 kg用ロードセルの実測と、気温・降雪量の予報を使用</p>
        </div>
        <span className="badge warning">実験 · 暫定校正</span>
      </div>
      {!settings || editing ? (
        <form className={styles.form} onSubmit={submit} autoComplete="off">
          <p className={styles.note}>
            同じ試験で測った受け板のみの値と、中央に重りを載せた値を入力します。配線や置き場所が変わったときは、受け板が空だと確認できた場合だけ「現在のゼロ点」を入力してください。設定はこのタブにのみ保存されます。
          </p>
          <details className={styles.import}>
            <summary>設定ファイルから入力</summary>
            <label>
              この端末の試算用JSON（4 KB以内）
              <input
                type="file"
                accept=".json,application/json"
                onChange={(event) => {
                  const { files, form } = event.currentTarget;
                  if (files?.[0] && form) void loadFile(files[0], form);
                }}
              />
            </label>
          </details>
          <div className={styles.fields}>
            {fields.map(([name, label]) => (
              <label key={name}>
                {label}
                <input
                  name={name}
                  type="number"
                  required={name !== "tareCounts"}
                  step="any"
                  defaultValue={
                    settings?.[name] ?? (name === "thresholdKg" ? "1.00" : "")
                  }
                />
              </label>
            ))}
          </div>
          {invalid && (
            <p role="alert" className={styles.hold}>
              入力を確認してください。専用の設定ファイルを選ぶか、各欄を入力します。読み値は−8388607〜8388606の整数で、試験時の2点には異なる値を使います。基準荷重は0.01〜5
              kg、目安は0.01 kg以上で基準荷重以下にしてください。
            </p>
          )}
          <div className={styles.actions}>
            <button type="submit">暫定値で試算</button>
            {settings && (
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setInvalid(false);
                }}
              >
                キャンセル
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <Result data={data} forecast={forecast} settings={settings} />
          <div className={styles.actions}>
            <button type="button" onClick={() => setEditing(true)}>
              設定を変更
            </button>
            <button type="button" onClick={() => save(null)}>
              設定を消去
            </button>
          </div>
        </>
      )}
      {storageError && (
        <p role="alert">
          タブ内の設定を読み書きできません。再読み込み後は設定を確認してください。
        </p>
      )}
      <p className={styles.note}>
        合成データで学習したモデルによる試算です。実雪での精度は未検証です。設置場所は自動判定しません。屋根全体の重さや除雪の安全判断には使えません。
      </p>
    </section>
  );
}
