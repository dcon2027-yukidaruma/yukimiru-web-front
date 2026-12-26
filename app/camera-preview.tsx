"use client";

import Image from "next/image";
import { type CSSProperties, useEffect, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { type Sample, type Source, formatTime } from "../lib/dashboard";
import {
  type CameraFrame,
  type FrameRequest,
  fetchCameraFrame,
  piPairing,
} from "../lib/camera-preview";
import styles from "./camera-preview.module.css";

const percent = new Intl.NumberFormat("ja", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function CameraPreview({
  origin,
  source,
  sample,
  stale,
}: {
  origin: string;
  source: Source;
  sample: Sample | null;
  stale: boolean;
}) {
  const [request, setRequest] = useState<{ index: FrameRequest }>({ index: 0 });
  const [result, setResult] = useState<{
    request: { index: FrameRequest };
    frame: CameraFrame | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(20_000);
    fetchCameraFrame(
      origin,
      request.index,
      AbortSignal.any([controller.signal, timeout]),
    ).then(
      (frame) => {
        if (!controller.signal.aborted) setResult({ request, frame });
      },
      () => {
        if (!controller.signal.aborted) setResult({ request, frame: null });
      },
    );
    return () => controller.abort();
  }, [origin, request]);

  const pending = result?.request !== request;
  const mismatched = !!result?.frame && result.frame.source !== source;
  const frame = mismatched ? null : result?.frame;
  const canGoBack = !pending && !!frame && frame.frame_index > 0;
  const canGoForward =
    !pending && !!frame && frame.frame_index + 1 < frame.frame_count;

  return (
    <section className="section" aria-labelledby="camera-preview-heading">
      <div className="section-heading">
        <div>
          <h2 id="camera-preview-heading">カーポートの積雪プレビュー</h2>
          <p>EK-RA8P1 カメラのローカル再生</p>
        </div>
        {frame && <span className="badge warning">{footageLabel(frame)}</span>}
      </div>
      {pending && <p role="status">フレームを読み込んでいます…</p>}
      {frame ? (
        <>
          <div className={styles.panels}>
            <figure className={styles.frame}>
              <Image
                unoptimized
                width={720}
                height={480}
                src={`data:image/png;base64,${frame.image_png_base64}`}
                alt="観測する屋根の四隅を緑の線で囲んだカメラ映像"
              />
              <figcaption>
                <time dateTime={frame.observed_at} title={frame.observed_at}>
                  {formatTime(frame.observed_at, "medium")}
                </time>
                <span>{frame.device_id}</span>
              </figcaption>
            </figure>
            <div className={styles.distribution}>
              <h3>区画ごとの雪被覆率</h3>
              <p className={styles.axis}>住宅側</p>
              <ol className={styles.grid} aria-label="3行3列の屋根区画">
                {frame.cells.map((cell) => (
                  <li
                    key={`${cell.row}-${cell.column}`}
                    className={styles.cell}
                    data-unknown={cell.snow_fraction === null}
                    style={
                      {
                        "--snow-fill": `${(cell.snow_fraction ?? 0) * 100}%`,
                      } as CSSProperties
                    }
                  >
                    <span className={styles.cellId}>
                      {cell.row}行{cell.column}列
                    </span>
                    <strong>
                      {cell.snow_fraction === null
                        ? "不明"
                        : percent.format(cell.snow_fraction)}
                    </strong>
                    <span className={styles.valid}>
                      有効 {percent.format(cell.valid_fraction)}
                    </span>
                  </li>
                ))}
              </ol>
              <p className={styles.axis}>道路側</p>
            </div>
          </div>
          <div className={styles.controls}>
            <Button
              variant="outlined"
              size="small"
              aria-disabled={!canGoBack}
              onClick={() => {
                if (canGoBack) setRequest({ index: frame.frame_index - 1 });
              }}
            >
              前のフレーム
            </Button>
            <span role="status">
              {frame.frame_index + 1} / {frame.frame_count}
            </span>
            <Button
              variant="outlined"
              size="small"
              aria-disabled={!canGoForward}
              onClick={() => {
                if (canGoForward) setRequest({ index: frame.frame_index + 1 });
              }}
            >
              次のフレーム
            </Button>
            {frame.footage === "capture" && (
              <Button
                variant="outlined"
                size="small"
                aria-disabled={pending}
                onClick={() => {
                  if (!pending) setRequest({ index: "latest" });
                }}
              >
                最新フレーム
              </Button>
            )}
          </div>
          <p className={styles.pairing}>{piPairing(frame, sample, stale)}</p>
          <p className={styles.detail}>
            画像からの被覆率推定 · {frame.model_version} · 校正{" "}
            {frame.calibration_version}
          </p>
        </>
      ) : !pending ? (
        <>
          {mismatched ? (
            <p role="status">
              表示中のデータ種別に対応するカメラ映像はありません。
            </p>
          ) : (
            <p role="alert">
              カメラ映像を取得できません。ローカルカメラAPIの起動と取得済みフレームを確認してください。
            </p>
          )}
          <Button
            variant="outlined"
            size="small"
            onClick={() => setRequest({ index: request.index })}
          >
            再試行
          </Button>
        </>
      ) : null}
    </section>
  );
}

function footageLabel(frame: CameraFrame) {
  if (frame.footage === "capture") {
    return frame.source === "measured" ? "実機取得（Pi）" : "模擬取得（Pi）";
  }
  return frame.footage === "synthetic" ? "合成映像" : "録画再生";
}
