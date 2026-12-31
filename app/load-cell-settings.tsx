"use client";

import { Button } from "@openameba/spindle-ui/Button";
import { InputLabel } from "@openameba/spindle-ui/Form/InputLabel";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import {
  formatValue,
  loadCellCapacity,
  loadCellIds,
  type Dashboard,
  type LoadCellId,
} from "../lib/dashboard";
import { formatHistoryTime } from "../lib/history";
import { countsRange, loadKg } from "../lib/load-cell-calibration";
import { useDashboard } from "../lib/use-dashboard";
import { useLoadCellCalibrationForm } from "./use-load-cell-calibration-form";
import { DeleteCalibration } from "./settings/delete-calibration";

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
  const {
    calibration,
    current,
    canCaptureLoaded,
    refs,
    message,
    error,
    capture,
    save,
    clear,
    editZero,
    resetFeedback,
  } = useLoadCellCalibrationForm(sensor, data, disconnected);
  const capacity = loadCellCapacity[sensor];
  const invalidField = error?.field;
  const headingId = `${sensor}-load-calibration-heading`;
  const zeroId = `${sensor}-zero-counts`;
  const loadedId = `${sensor}-loaded-counts`;
  const weightId = `${sensor}-reference-kg`;
  const messageId = `${sensor}-load-error`;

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
        onChange={resetFeedback}
        aria-describedby={error ? messageId : undefined}
      >
        <InputLabel id={zeroId}>無荷重時の値（counts）</InputLabel>
        <TextField
          ref={refs.zero}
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
          onChange={editZero}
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
          ref={refs.weight}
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
          ref={refs.loaded}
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
            {error.message}
          </p>
        )}
        <div className="roof-calibration-actions">
          <Button type="submit" variant="contained" size="medium">
            校正を保存
          </Button>
          {calibration && (
            <DeleteCalibration
              key={calibration.calibratedAt}
              label="校正を削除"
              title={`ロードセル（${capacity}kg用）の校正を削除しますか？`}
              description="再び校正するまで、実測の概要と履歴には荷重（kg）の代わりに計測値（counts）が表示されます。この操作は取り消せません。"
              onDelete={clear}
            />
          )}
        </div>
      </form>
      <p role="status">{message}</p>
    </section>
  );
}
