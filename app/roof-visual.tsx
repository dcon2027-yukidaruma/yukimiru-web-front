"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  distanceCmMetric,
  formatValue,
  type Dashboard,
  type Source,
} from "../lib/dashboard";
import { demoCalibration } from "../lib/demo-dashboard";
import { useRoofCalibration } from "../lib/roof-calibration";
import { calculateSnowDepth } from "../lib/snow-depth";
import { roofDepth } from "../lib/roof-scenario";
import { useTutorialBlocking } from "./first-visit-tour";
import { RoofCameraControls } from "./roof-camera-controls";
import type { CameraAction, RoofScene } from "./roof-scene";
import { LoadingStatus, Skeleton } from "./skeleton";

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

function formatDistance(value: number): string {
  return `${formatValue(value, distanceCmMetric.digits)} ${distanceCmMetric.unit}`;
}

export function RoofVisual({
  data,
  source,
  disconnected,
  demo = false,
  loadCellsCalibrated = false,
}: {
  data: Dashboard | null;
  source: Source;
  disconnected: boolean;
  demo?: boolean;
  loadCellsCalibrated?: boolean;
}) {
  const tutorialBlocking = useTutorialBlocking();
  const storedCalibration = useRoofCalibration(source);
  const calibration = demo ? demoCalibration : storedCalibration;
  const depth = calculateSnowDepth(data, calibration, disconnected);
  const { depthCm } = depth;
  const { label: depthLabel, message: depthMessage } = roofDepth(depth);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [snowError, setSnowError] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<RoofScene | null>(null);

  useEffect(
    () => () => {
      scene.current?.dispose();
      scene.current = null;
    },
    [],
  );

  useEffect(() => {
    // The guide intercepts model interaction; wait until the controls are usable.
    if (scene.current || tutorialBlocking) return;
    let disposed = false;
    void Promise.resolve()
      .then(() => {
        if (!window.WebGL2RenderingContext)
          throw new Error("WebGL unavailable");
        return import("./roof-scene");
      })
      .then(async ({ mountRoofScene }) => {
        if (disposed || !host.current) return;
        const mounted = await mountRoofScene(host.current, setSnowError, () =>
          setStatus("unavailable"),
        );
        if (disposed) {
          mounted.dispose();
          return;
        }
        scene.current = mounted;
        setStatus("ready");
      })
      .catch(() => {
        if (!disposed) setStatus("unavailable");
      });
    return () => {
      disposed = true;
    };
  }, [data, tutorialBlocking]);

  useEffect(() => {
    if (status === "ready") scene.current?.view(depthCm);
  }, [status, depthCm, data]);

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = keyboardControls[event.key];
    if (action && status === "ready") {
      event.preventDefault();
      scene.current?.camera(action);
    }
  }

  const measuredDistance =
    depth.distanceCm === null ? "―" : formatDistance(depth.distanceCm);
  const referenceDistance = calibration
    ? formatDistance(calibration.referenceDistanceCm)
    : "未設定";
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
                  この環境では3D表示を利用できません。積雪深の状態は右側または下で確認できます。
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
            <RoofCameraControls
              disabled={status !== "ready"}
              onCamera={(action) => scene.current?.camera(action)}
            />
          </div>
        </div>
        <div className="roof-visual-details">
          <dl>
            <div>
              <dt>積雪深</dt>
              <dd aria-live="polite">
                <strong>
                  {loadingData ? <Skeleton width="3em" /> : depthLabel}
                </strong>
              </dd>
            </div>
            <div>
              <dt>除雪の必要性</dt>
              <dd>
                {loadingData && demo ? (
                  <Skeleton width="5em" />
                ) : (
                  <span className="badge warning">
                    {demo && depth.status === "available"
                      ? "除雪推奨"
                      : "判定不可"}
                  </span>
                )}
              </dd>
            </div>
          </dl>
          {(loadingData || depthMessage) && (
            <p>
              {loadingData ? <Skeleton width="90%" /> : depthMessage}
              {depth.status === "out_of_range" &&
                measuredDistance === referenceDistance &&
                `差は${formatDistance(10 ** -distanceCmMetric.digits)}未満です。`}
            </p>
          )}
          {!demo && (
            <p>
              {loadCellsCalibrated
                ? "荷重から除雪の必要性を判定する基準は設定されていません。"
                : "荷重センサーが未校正のため、除雪の必要性は判定できません。"}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
