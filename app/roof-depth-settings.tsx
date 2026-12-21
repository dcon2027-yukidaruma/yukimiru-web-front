"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { InputLabel } from "@openameba/spindle-ui/Form/InputLabel";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { deviceId, type Source } from "../lib/dashboard";
import {
  storeRoofCalibration,
  useRoofCalibration,
} from "../lib/roof-calibration";
import { parseSnowDepthCalibration } from "../lib/snow-depth";

export function RoofDepthSettings({ source }: { source: Source }) {
  const calibration = useRoofCalibration(source);
  const [message, setMessage] = useState("");
  const label = source === "measured" ? "実測" : "デモ・再生";
  const headingId = `${source}-calibration-heading`;
  const distanceId = `${source}-reference-distance`;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const settings = parseSnowDepthCalibration({
      deviceId,
      source,
      referenceDistanceCm: Number(form.get("referenceDistanceCm")),
      direction: form.get("vertical") === "on" ? "vertical_down" : null,
      calibratedAt: new Date().toISOString(),
    });
    if (!settings) {
      setMessage("基準距離と設置方向を確認してください。");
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
      <form key={calibration?.calibratedAt ?? source} onSubmit={save}>
        <InputLabel id={distanceId}>無積雪時の基準距離（cm）</InputLabel>
        <TextField
          variant="large"
          type="number"
          inputMode="decimal"
          id={distanceId}
          name="referenceDistanceCm"
          min="2"
          max="400"
          step="any"
          required
          defaultValue={calibration?.referenceDistanceCm ?? ""}
        />
        <label className="roof-calibration-confirmation">
          <input type="checkbox" name="vertical" required />
          センサーの向きと基準距離を確認済み
        </label>
        <div className="roof-calibration-actions">
          <Button type="submit" size="medium" variant="contained">
            保存する
          </Button>
          {calibration && (
            <Button
              type="button"
              size="medium"
              variant="outlined"
              onClick={clear}
            >
              設定を削除
            </Button>
          )}
        </div>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
