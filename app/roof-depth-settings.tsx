"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { InputLabel } from "@openameba/spindle-ui/Form/InputLabel";
import { InvalidMessage } from "@openameba/spindle-ui/Form/InvalidMessage";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { deviceId, type Source } from "../lib/dashboard";
import { DeleteCalibration } from "./settings/delete-calibration";
import { calibrationTimestamp } from "../lib/freshness";
import {
  storeRoofCalibration,
  useRoofCalibration,
} from "../lib/roof-calibration";
import {
  parseSnowDepthCalibration,
  referenceDistanceRangeCm,
} from "../lib/snow-depth";

const { minExclusive, max } = referenceDistanceRangeCm;

function validateDistance(input: HTMLInputElement) {
  const cm = input.valueAsNumber;
  let error = "";
  if (!Number.isFinite(cm)) error = "基準距離を数値で入力してください。";
  else if (cm <= minExclusive)
    error = `基準距離には${minExclusive}cmを超える値を入力してください。`;
  else if (cm > max) error = `基準距離には${max}cm以下の値を入力してください。`;
  // HTML の min では下限値そのものを除外できない。
  input.setCustomValidity(error);
  return error;
}

export function RoofDepthSettings({ source }: { source: Source }) {
  const calibration = useRoofCalibration(source);
  const [message, setMessage] = useState("");
  const distanceRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const focusAfterDelete = useRef(false);
  const [distanceError, setDistanceError] = useState("");
  const [confirmationError, setConfirmationError] = useState(false);
  const label = source === "measured" ? "実測" : "デモ・再生";
  const headingId = `${source}-calibration-heading`;
  const distanceId = `${source}-reference-distance`;
  const distanceHelpId = `${distanceId}-help`;
  const confirmationErrorId = `${source}-confirmation-error`;

  useLayoutEffect(() => {
    // Keep the focused controls mounted and React's change tracking in sync.
    const distance = distanceRef.current;
    if (distance) distance.value = distance.defaultValue;
    if (confirmationRef.current) confirmationRef.current.checked = false;
    if (focusAfterDelete.current) {
      distance?.focus();
      focusAfterDelete.current = false;
    }
  }, [source, calibration?.calibratedAt, calibration?.referenceDistanceCm]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const distance = distanceRef.current!;
    const confirmation = confirmationRef.current!;
    const settings = parseSnowDepthCalibration({
      deviceId,
      source,
      calibratedAt: calibrationTimestamp(),
      referenceDistanceCm: distance.valueAsNumber,
      direction: confirmation.checked ? "vertical_down" : null,
    });
    if (!settings) {
      const error = validateDistance(distance);
      setDistanceError(error);
      setConfirmationError(!confirmation.checked);
      setMessage("");
      (error ? distance : confirmation).focus();
      return;
    }
    try {
      storeRoofCalibration(source, settings);
      setMessage("設定を保存しました。次回計測から反映します。");
    } catch {
      setMessage("このブラウザーに設定を保存できませんでした。");
    }
  }

  function clear() {
    try {
      storeRoofCalibration(source, null);
      focusAfterDelete.current = true;
      distanceRef.current?.setCustomValidity("");
      setDistanceError("");
      setConfirmationError(false);
      setMessage("設定を削除しました。");
    } catch {
      setMessage("このブラウザーの設定を削除できませんでした。");
    }
  }

  return (
    <section className="roof-depth-settings" aria-labelledby={headingId}>
      <div className="roof-calibration-heading">
        <h3 id={headingId}>{label}</h3>
        <span className={`badge ${calibration ? "ok" : "neutral"}`}>
          {calibration ? "設定済み" : "未設定"}
        </span>
      </div>
      <form onSubmit={save} onChange={() => setMessage("")} noValidate>
        <InputLabel id={distanceId}>無積雪時の基準距離（cm）</InputLabel>
        <TextField
          ref={distanceRef}
          variant="large"
          type="number"
          inputMode="decimal"
          id={distanceId}
          name="referenceDistanceCm"
          max={max}
          step="any"
          required
          hasError={!!distanceError}
          aria-invalid={!!distanceError}
          aria-describedby={distanceHelpId}
          onChange={(event) => {
            const error = validateDistance(event.currentTarget);
            if (distanceError) setDistanceError(error);
          }}
          defaultValue={calibration?.referenceDistanceCm ?? ""}
        />
        {distanceError ? (
          <InvalidMessage id={distanceHelpId} role="alert" visible>
            {distanceError}
          </InvalidMessage>
        ) : (
          <small id={distanceHelpId}>
            {minExclusive}cmを超え、{max}cm以下（小数可）
          </small>
        )}
        <label className="roof-calibration-confirmation">
          <input
            ref={confirmationRef}
            type="checkbox"
            name="vertical"
            required
            aria-invalid={confirmationError}
            aria-describedby={
              confirmationError ? confirmationErrorId : undefined
            }
            onChange={() => setConfirmationError(false)}
          />
          センサーの向きと基準距離を確認済み
        </label>
        {confirmationError && (
          <InvalidMessage id={confirmationErrorId} role="alert" visible>
            センサーの向き（鉛直下向き）と基準距離を確認し、チェックを入れてください。
          </InvalidMessage>
        )}
        <div className="roof-calibration-actions">
          <Button type="submit" size="medium" variant="contained">
            保存する
          </Button>
          {calibration && (
            <DeleteCalibration
              key={calibration.calibratedAt}
              label="設定を削除"
              title={`${label}の積雪深の設定を削除しますか？`}
              description={`基準距離（${calibration.referenceDistanceCm}cm）を削除すると、再設定するまで${source === "measured" ? "実測" : "再生データ"}の積雪深を表示できません。この操作は取り消せません。`}
              onDelete={clear}
            />
          )}
        </div>
      </form>
      <p role="status">{message}</p>
    </section>
  );
}
