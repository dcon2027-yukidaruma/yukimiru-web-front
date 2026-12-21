"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Dashboard, Source } from "../lib/dashboard";
import {
  actualDepthStatus,
  markerStatus,
  roofMarkers,
  scenarioDepth,
  scenarioStatus,
  type RoofMode,
} from "../lib/roof-scenario";
import type { CameraAction, RoofScene } from "./roof-scene";

const cameraControls: {
  action: CameraAction;
  title: string;
  symbol: string;
}[] = [
  { action: "left", title: "左へ回転", symbol: "↶" },
  { action: "right", title: "右へ回転", symbol: "↷" },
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
  const [depth, setDepth] = useState<number>(scenarioDepth.initial);
  const [mode, setMode] = useState<RoofMode>("snow");
  const [selectedId, setSelectedId] = useState(roofMarkers[0].id);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [snowError, setSnowError] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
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
        if (disposed || !host.current || !overlay.current) return;
        scene.current = mountRoofScene(
          host.current,
          overlay.current,
          setSnowError,
          () => setStatus("unavailable"),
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
    if (status === "ready") scene.current?.view(mode, depth, selectedId);
  }, [status, depth, mode, selectedId]);

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const action = keyboardControls[event.key];
    if (action && status === "ready") {
      event.preventDefault();
      scene.current?.camera(action);
    }
  }

  const scenario = scenarioStatus(depth);
  const marker = roofMarkers.find((item) => item.id === selectedId)!;
  const selectedMarkerStatus = markerStatus(marker, data, disconnected);
  const depthState = actualDepthStatus(data, disconnected);

  return (
    <section className="roof-visual" aria-labelledby="roof-visual-heading">
      <div className="section-heading roof-visual-heading">
        <div>
          <h2 id="roof-visual-heading">3Dで屋根雪を見る</h2>
          <p>
            家のまわりを回転して、仮想の積雪とセンサーの配置を確認できます。
          </p>
        </div>
        <span className="badge neutral">模式図</span>
      </div>
      <div className="roof-visual-grid">
        <div className="roof-model-column">
          <div className="roof-model-stage">
            <div
              className="roof-view-tabs"
              role="group"
              aria-label="3Dの表示内容"
            >
              <button
                type="button"
                aria-pressed={mode === "snow"}
                onClick={() => setMode("snow")}
              >
                仮想積雪
              </button>
              <button
                type="button"
                aria-pressed={mode === "sensors"}
                onClick={() => setMode("sensors")}
              >
                センサー配置
              </button>
            </div>
            <div className="roof-model-label">
              {mode === "snow" ? (
                <>
                  仮想積雪（デモ）<strong>{depth} cm</strong>
                </>
              ) : (
                <>
                  配置イメージ<strong>模式図</strong>
                </>
              )}
            </div>
            <div
              className="roof-viewport"
              role="group"
              aria-label="家の3Dモデル。矢印で回転、プラスとマイナスで拡大・縮小、Homeで視点を戻す"
              tabIndex={0}
              onKeyDown={handleKeys}
              data-render-state={status}
            >
              <div className="roof-canvas" ref={host} />
              <div
                className="roof-marker-layer"
                ref={overlay}
                hidden={mode !== "sensors" || status !== "ready"}
              >
                {roofMarkers.map((item, index) => (
                  <button
                    className="roof-marker"
                    type="button"
                    key={item.id}
                    data-roof-marker={item.id}
                    aria-label={item.label}
                    aria-pressed={selectedId === item.id}
                    onClick={() => setSelectedId(item.id)}
                  >
                    {index + 1}
                  </button>
                ))}
              </div>
              {status !== "ready" && (
                <p className="roof-render-placeholder" role="status">
                  {status === "loading"
                    ? "3Dモデルを読み込んでいます…"
                    : "この環境では3D表示を利用できません。計測値と仮想積雪の条件は右側または下で確認できます。"}
                </p>
              )}
              {status === "ready" && mode === "snow" && snowError && (
                <p
                  className="roof-render-placeholder roof-render-error"
                  role="status"
                >
                  積雪の描画を読み込めませんでした。積雪量を変更すると再試行できます。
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
          <p className="roof-model-caption">
            ドラッグやスワイプで回転・ピンチで拡大縮小。キーボードでも操作できます。
          </p>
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
                <dt>積雪深</dt>
                <dd>
                  <strong>{depthState}</strong>
                </dd>
              </div>
              <div>
                <dt>除雪の必要性</dt>
                <dd>
                  <span className="badge warning">判定不可</span>
                </dd>
              </div>
            </dl>
            <p>
              超音波は距離、ロードセルは生データです。実際の積雪深・積雪荷重を算出するには校正が必要です。
            </p>
          </div>
          {mode === "snow" ? (
            <div className="roof-scenario-panel">
              <h3>仮想積雪（デモ）</h3>
              <div className="roof-depth-line">
                <label htmlFor="roof-depth">仮の積雪深</label>
                <output htmlFor="roof-depth">
                  <strong>{depth}</strong> cm
                </output>
              </div>
              <input
                id="roof-depth"
                type="range"
                min={scenarioDepth.min}
                max={scenarioDepth.max}
                step={scenarioDepth.step}
                value={depth}
                aria-valuetext={`${depth}センチメートル（仮想）`}
                onChange={(event) => setDepth(Number(event.target.value))}
              />
              <div className="roof-scale" aria-hidden="true">
                <span>0 cm</span>
                <span>60 cm</span>
                <span>120 cm</span>
              </div>
              <div className="roof-scenario-result" aria-live="polite">
                <span>仮定の判定例</span>
                <span
                  className={`badge ${scenario.caution ? "warning" : "neutral"}`}
                >
                  {scenario.label}
                </span>
              </div>
              <p>
                60
                cmを仮の判定ラインとした操作デモです。実際の除雪の判断基準や安全性を示すものではありません。
              </p>
            </div>
          ) : (
            <div className="roof-sensor-panel">
              <h3>センサーと計測装置</h3>
              <label htmlFor="roof-marker-select">装置を選ぶ</label>
              <select
                id="roof-marker-select"
                value={selectedId}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {roofMarkers.map((item, index) => (
                  <option value={item.id} key={item.id}>
                    {index + 1}　{item.label}
                  </option>
                ))}
              </select>
              <div className="roof-marker-detail" aria-live="polite">
                <h4>{marker.label}</h4>
                <span className={`badge ${selectedMarkerStatus.state}`}>
                  {selectedMarkerStatus.label}
                </span>
                <p>{marker.description}</p>
              </div>
              <p className="roof-marker-reference">
                配置イメージ（参考資料に基づく模式図）。開発中の模擬屋根仕様（32°）を一般住宅に置き換えています。実際の設置座標や配線経路は未確認です。
              </p>
              <p>
                <a
                  href="https://github.com/dcon2027-yukidaruma/yukimiru_hardware/blob/main/params/project_spec.yaml"
                  target="_blank"
                  rel="noreferrer"
                >
                  模擬屋根の仕様
                </a>
                ・
                <a
                  href="https://github.com/dcon2027-yukidaruma/yukimiru-client/blob/main/docs/spec.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  センサー仕様
                </a>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
