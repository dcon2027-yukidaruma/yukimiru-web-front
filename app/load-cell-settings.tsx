"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { InputLabel } from "@openameba/spindle-ui/Form/InputLabel";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import {
  deviceId,
  formatValue,
  loadCellCapacity,
  loadCellIds,
  type Dashboard,
  type LoadCellId,
} from "../lib/dashboard";
import { calibrationTimestamp } from "../lib/freshness";
import { formatHistoryTime } from "../lib/history";
import {
  countsRange,
  currentLoadCellReading,
  isCalibrationCounts,
  loadKg,
  parseLoadCellCalibration,
} from "../lib/load-cell-calibration";
import {
  storeLoadCellCalibration,
  useLoadCellCalibration,
} from "../lib/load-cell-calibration-storage";
import { useDashboard } from "../lib/use-dashboard";

export function LoadCellCalibrationSettings() {
  const { data, error, live } = useDashboard("measured");
  return (
    <section className="section" aria-labelledby="load-calibration-heading">
      <div className="section-heading">
        <div>
          <h2 id="load-calibration-heading">ロードセルの校正（実測）</h2>
          <p>
            各センサーの無荷重時と既知の重りを載せた時の値を取り込み、重りの質量を入力します。重りを載せた後は計測日時の更新を待ってください。設定はこのブラウザーに保存されます。
          </p>
        </div>
      </div>
      <div className="roof-calibration-grid">
        {loadCellIds.map((sensor) => (
          <LoadCellSettings
            key={sensor}
            sensor={sensor}
            data={data}
            disconnected={error && !live}
          />
        ))}
      </div>
    </section>
  );
}

function LoadCellSettings({
  sensor,
  data,
  disconnected,
}: {
  sensor: LoadCellId;
  data: Dashboard | null;
  disconnected: boolean;
}) {
  const calibration = useLoadCellCalibration(sensor);
  const capacity = loadCellCapacity[sensor];
  const zeroRef = useRef<HTMLInputElement>(null);
  const loadedRef = useRef<HTMLInputElement>(null);
  const weightRef = useRef<HTMLInputElement>(null);
  const focusAfterDelete = useRef(false);
  const [zeroCapturedAt, setZeroCapturedAt] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<
    "zero" | "weight" | "loaded" | null
  >(null);
  const current = currentLoadCellReading(
    data,
    sensor,
    disconnected,
    calibrationTimestamp(),
  );
  const canCaptureLoaded =
    !!current &&
    (zeroCapturedAt === null ||
      Date.parse(current.observedAt) > Date.parse(zeroCapturedAt));
  const headingId = `${sensor}-load-calibration-heading`;
  const zeroId = `${sensor}-zero-counts`;
  const loadedId = `${sensor}-loaded-counts`;
  const weightId = `${sensor}-reference-kg`;
  const messageId = `${sensor}-load-error`;

  useLayoutEffect(() => {
    for (const ref of [zeroRef, loadedRef, weightRef]) {
      if (ref.current) ref.current.value = ref.current.defaultValue;
    }
    setZeroCapturedAt(null);
    if (focusAfterDelete.current) {
      zeroRef.current?.focus();
      focusAfterDelete.current = false;
    }
  }, [calibration]);

  function capture(field: "zero" | "loaded") {
    setMessage("");
    setInvalidField(null);
    const reading = currentLoadCellReading(
      data,
      sensor,
      disconnected,
      calibrationTimestamp(),
    );
    if (
      !reading ||
      (field === "loaded" &&
        zeroCapturedAt !== null &&
        Date.parse(reading.observedAt) <= Date.parse(zeroCapturedAt))
    ) {
      setError("新しい有効な計測値を取得するまでお待ちください。");
      return;
    }
    if (field === "zero") {
      zeroRef.current!.value = String(reading.counts);
      loadedRef.current!.value = "";
      setZeroCapturedAt(reading.observedAt);
    } else loadedRef.current!.value = String(reading.counts);
    setError("");
    setMessage(
      `${field === "zero" ? "無荷重時" : "荷重時"}の値を取り込みました。`,
    );
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const zero = zeroRef.current!;
    const loaded = loadedRef.current!;
    const weight = weightRef.current!;
    const settings = parseLoadCellCalibration({
      deviceId,
      sensorId: sensor,
      zeroCounts: zero.valueAsNumber,
      loadedCounts: loaded.valueAsNumber,
      referenceKg: weight.valueAsNumber,
      calibratedAt: calibrationTimestamp(),
    });
    if (!settings) {
      setMessage("");
      if (!isCalibrationCounts(zero.valueAsNumber)) {
        setError("無荷重時の値に有効な整数（counts）を入力してください。");
        setInvalidField("zero");
        zero.focus();
      } else if (
        !Number.isFinite(weight.valueAsNumber) ||
        weight.valueAsNumber <= 0 ||
        weight.valueAsNumber > capacity
      ) {
        setError(
          `重りの質量は0kgより大きく、${capacity}kg以下にしてください。`,
        );
        setInvalidField("weight");
        weight.focus();
      } else if (!isCalibrationCounts(loaded.valueAsNumber)) {
        setError("荷重時の値に有効な整数（counts）を入力してください。");
        setInvalidField("loaded");
        loaded.focus();
      } else {
        setError("無荷重時と荷重時で異なる計測値を取得してください。");
        setInvalidField("loaded");
        loaded.focus();
      }
      return;
    }
    try {
      storeLoadCellCalibration(sensor, settings);
      setError("");
      setInvalidField(null);
      setMessage("校正を保存しました。実測の荷重をkgで表示します。");
    } catch {
      setMessage("このブラウザーに設定を保存できませんでした。");
    }
  }

  function clear() {
    try {
      storeLoadCellCalibration(sensor, null);
      focusAfterDelete.current = true;
      setError("");
      setInvalidField(null);
      setMessage("校正を削除しました。");
    } catch {
      setMessage("このブラウザーの設定を削除できませんでした。");
    }
  }

  return (
    <section className="roof-depth-settings" aria-labelledby={headingId}>
      <div className="roof-calibration-heading">
        <h3 id={headingId}>ロードセル（{capacity}kg用）</h3>
        <span className={`badge ${calibration ? "ok" : "neutral"}`}>
          {calibration ? "設定済み" : "未設定"}
        </span>
      </div>
      <p className="load-calibration-current">
        現在値{" "}
        <strong>
          {current ? `${formatValue(current.counts, 0)} counts` : "取得待ち"}
        </strong>
        {current && calibration && (
          <small>
            換算値{" "}
            <strong>
              {formatValue(loadKg(current.counts, calibration), 2)} kg
            </strong>
          </small>
        )}
        {current && <small>{formatHistoryTime(current.observedAt)}</small>}
      </p>
      <form
        noValidate
        onSubmit={save}
        onChange={() => {
          setMessage("");
          setError("");
          setInvalidField(null);
        }}
        aria-describedby={error ? messageId : undefined}
      >
        <InputLabel id={zeroId}>無荷重時の値（counts）</InputLabel>
        <TextField
          ref={zeroRef}
          id={zeroId}
          hasError={invalidField === "zero"}
          aria-invalid={invalidField === "zero"}
          aria-describedby={invalidField === "zero" ? messageId : undefined}
          variant="large"
          type="number"
          inputMode="numeric"
          step="1"
          min={countsRange.min + 1}
          max={countsRange.max - 1}
          required
          defaultValue={calibration?.zeroCounts ?? ""}
          onChange={() => setZeroCapturedAt(null)}
        />
        <Button
          type="button"
          variant="outlined"
          size="medium"
          disabled={!current}
          onClick={() => capture("zero")}
        >
          無荷重時の値を取得
        </Button>
        <InputLabel id={weightId}>重りの質量（kg）</InputLabel>
        <TextField
          ref={weightRef}
          id={weightId}
          hasError={invalidField === "weight"}
          aria-invalid={invalidField === "weight"}
          aria-describedby={invalidField === "weight" ? messageId : undefined}
          variant="large"
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          max={capacity}
          required
          defaultValue={calibration?.referenceKg ?? ""}
        />
        <InputLabel id={loadedId}>荷重時の値（counts）</InputLabel>
        <TextField
          ref={loadedRef}
          id={loadedId}
          hasError={invalidField === "loaded"}
          aria-invalid={invalidField === "loaded"}
          aria-describedby={invalidField === "loaded" ? messageId : undefined}
          variant="large"
          type="number"
          inputMode="numeric"
          step="1"
          min={countsRange.min + 1}
          max={countsRange.max - 1}
          required
          defaultValue={calibration?.loadedCounts ?? ""}
        />
        <Button
          type="button"
          variant="outlined"
          size="medium"
          disabled={!canCaptureLoaded}
          onClick={() => capture("loaded")}
        >
          荷重時の値を取得
        </Button>
        {error && (
          <p id={messageId} role="alert" className="load-calibration-error">
            {error}
          </p>
        )}
        <div className="roof-calibration-actions">
          <Button type="submit" variant="contained" size="medium">
            校正を保存
          </Button>
          {calibration && (
            <Button
              type="button"
              variant="outlined"
              size="medium"
              onClick={clear}
            >
              校正を削除
            </Button>
          )}
        </div>
      </form>
      <p role="status">{message}</p>
    </section>
  );
}
