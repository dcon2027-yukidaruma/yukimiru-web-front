"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import Link from "next/link";
import { formatValue, type Dashboard, type Source } from "../lib/dashboard";
import { useRoofCalibration } from "../lib/roof-calibration";
import { calculateSnowDepth } from "../lib/snow-depth";
import { roofDepth } from "../lib/roof-scenario";
import type { CameraAction, RoofScene } from "./roof-scene";
import { LoadingStatus, Skeleton } from "./skeleton";

const cameraControls: {
  action: CameraAction;
  title: string;
  symbol: string;
}[] = [
  { action: "closer", title: "拡大", symbol: "+" },
  { action: "farther", title: "縮小", symbol: "−" },
  { action: "reset", title: "視点を戻す", symbol: "↺" },
];
const keyboardControls: Readonly<Record<string, CameraAction>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  "+": "closer",
  "=": "closer",
  "-": "farther",
  Home: "reset",
};

export function RoofVisual({
  data,
  source,
  disconnected,
}: {
  data: Dashboard | null;
  source: Source;
  disconnected: boolean;
}) {
  const calibration = useRoofCalibration(source);
  const depth = calculateSnowDepth(data, calibration, disconnected);
  const { depthCm } = depth;
  const { label: depthLabel, message: depthMessage } = roofDepth(depth);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [snowError, setSnowError] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<RoofScene | null>(null);

  useEffect(() => {
    let disposed = false;
    void Promise.resolve()
      .then(() => {
        if (!window.WebGL2RenderingContext)
          throw new Error("WebGL unavailable");
        return import("./roof-scene");
      })
      .then(({ mountRoofScene }) => {
        if (disposed || !host.current) return;
        scene.current = mountRoofScene(host.current, setSnowError, () =>
          setStatus("unavailable"),
        );
        setStatus("ready");
      })
      .catch(() => {
        if (!disposed) setStatus("unavailable");
      });
    return () => {
      disposed = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (status === "ready") scene.current?.view(depthCm);
  }, [status, depthCm, data]);

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const action = keyboardControls[event.key];
    if (action && status === "ready") {
      event.preventDefault();
      scene.current?.camera(action);
    }
  }

  const measuredDistance = depth.distanceCm;
  const referenceDistance = calibration?.referenceDistanceCm ?? null;
  const loadingData = !data && !disconnected;

  return (
    <section className="roof-visual" aria-label="屋根雪の3Dモデル">
      <div className="roof-visual-grid">
        <div className="roof-model-column">
          <div className="roof-model-stage">
            <div
              className="roof-viewport"
              role="group"
              aria-label="家の3Dモデル。矢印で回転、プラスとマイナスで拡大・縮小、Homeで視点を戻す"
              tabIndex={0}
              onKeyDown={handleKeys}
              data-render-state={status}
            >
              <div className="roof-canvas" ref={host} />
              {status === "loading" && (
                <>
                  <LoadingStatus>3Dモデルを読み込んでいます…</LoadingStatus>
                  <Skeleton className="roof-model-skeleton" height="100%" />
                </>
              )}
              {status === "unavailable" && (
                <p className="roof-render-placeholder" role="status">
                  この環境では3D表示を利用できません。積雪深の状態と計測値は右側または下で確認できます。
                </p>
              )}
              {status === "ready" && snowError && (
                <p
                  className="roof-render-placeholder roof-render-error"
                  role="status"
                >
                  積雪の描画を読み込めませんでした。次回のデータ更新時に再試行します。
                </p>
              )}
            </div>
            <div
              className="roof-camera-controls"
              role="group"
              aria-label="3D視点の操作"
            >
              {cameraControls.map(({ action, title, symbol }) => (
                <button
                  type="button"
                  key={action}
                  aria-label={title}
                  title={title}
                  disabled={status !== "ready"}
                  onClick={() => scene.current?.camera(action)}
                >
                  {symbol}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="roof-visual-details">
          <div className="roof-actual-status">
            <h3>
              {source === "measured"
                ? "実測データからの判断"
                : "再生データからの判断"}
            </h3>
            <dl>
              <div>
                <dt>積雪深（推定）</dt>
                <dd aria-live="polite">
                  <strong>
                    {loadingData ? <Skeleton width="3em" /> : depthLabel}
                  </strong>
                </dd>
              </div>
              <div>
                <dt>除雪の必要性</dt>
                <dd>
                  <span className="badge warning">判定不可</span>
                </dd>
              </div>
            </dl>
            {(loadingData || depthMessage) && (
              <p>{loadingData ? <Skeleton width="90%" /> : depthMessage}</p>
            )}
            <p>荷重センサーが未校正のため、除雪の必要性は判定できません。</p>
          </div>
          <div className="roof-actual-status">
            <dl>
              <div>
                <dt>超音波の計測距離</dt>
                <dd>
                  {loadingData ? (
                    <Skeleton width="4em" />
                  ) : measuredDistance === null ? (
                    "―"
                  ) : (
                    `${formatValue(measuredDistance)} cm`
                  )}
                </dd>
              </div>
              <div>
                <dt>無積雪時の基準距離</dt>
                <dd>
                  {referenceDistance === null
                    ? "未設定"
                    : `${formatValue(referenceDistance)} cm`}
                </dd>
              </div>
            </dl>
            <p>
              <Link
                className="spui-TextLink spui-TextLink--subtle"
                href="/settings/"
              >
                積雪深の設定
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
