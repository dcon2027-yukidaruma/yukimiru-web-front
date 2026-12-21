"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { deviceId, type Source } from "../lib/dashboard";
import { storeRoofCalibration } from "../lib/roof-calibration";
import {
  parseSnowDepthCalibration,
  type SnowDepthCalibration,
} from "../lib/snow-depth";

export function RoofDepthSettings({
  source,
  calibration,
}: {
  source: Source;
  calibration: SnowDepthCalibration | null;
}) {
  const [message, setMessage] = useState("");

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
    <details className="roof-depth-settings">
      <summary>積雪深の設定</summary>
      <form key={calibration?.calibratedAt ?? source} onSubmit={save}>
        <p>
          鉛直下向きに固定したHC-SR04から、雪のない屋根面までの距離を実測して入力します。
        </p>
        <label htmlFor="roof-reference-distance">
          無積雪時の基準距離（cm）
        </label>
        <input
          type="number"
          inputMode="decimal"
          id="roof-reference-distance"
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
        <p>
          このブラウザーの{source === "measured" ? "実測" : "デモ・再生"}
          用設定です。保存後の計測から反映します。
        </p>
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
    </details>
  );
}
