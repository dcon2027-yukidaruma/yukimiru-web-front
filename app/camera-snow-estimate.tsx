"use client";

import { useEffect, useState } from "react";
import { apiOrigin, formatTime, formatValue } from "../lib/dashboard";
import styles from "./camera-snow-estimate.module.css";

export const cameraSnowDevice = "roof-01";
const refreshMilliseconds = 30_000;
const maxValidityMilliseconds = 180_000;
const requestTimeoutMilliseconds = 10_000;

type Estimate = {
  depthCm: number;
  observedAt: string;
  expires: number;
  extrapolated: boolean;
};

function parseEstimate(value: unknown, now: number): Estimate | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const {
    depth_cm: depthCm,
    observed_at: observedAt,
    valid_until: validUntil,
  } = row;
  if (
    row.device_id !== cameraSnowDevice ||
    row.source !== "camera_estimate" ||
    row.target !== "far_edge_center" ||
    row.status !== "provisional" ||
    typeof depthCm !== "number" ||
    !Number.isFinite(depthCm) ||
    depthCm < 0 ||
    typeof observedAt !== "string" ||
    typeof validUntil !== "string"
  ) {
    return null;
  }
  const observed = Date.parse(observedAt);
  const expires = Date.parse(validUntil);
  if (!(
    observed <= now &&
    now < expires &&
    expires - observed <= maxValidityMilliseconds
  ))
    return null;
  return {
    depthCm,
    observedAt,
    expires,
    extrapolated: row.reason === "extrapolated",
  };
}

export function CameraSnowEstimate() {
  const [estimate, setEstimate] = useState<Estimate | "loading" | null>(
    "loading",
  );

  useEffect(() => {
    const lifetime = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      let next: Estimate | null = null;
      try {
        const response = await fetch(
          new URL("/api/v1/camera-snow-estimate", apiOrigin),
          {
            cache: "no-store",
            signal: AbortSignal.any([
              lifetime.signal,
              AbortSignal.timeout(requestTimeoutMilliseconds),
            ]),
          },
        );
        if (response.ok)
          next = parseEstimate(await response.json(), Date.now());
      } catch {
        // A failed request clears the current estimate.
      }
      if (lifetime.signal.aborted) return;
      clearTimeout(expiry);
      setEstimate(next);
      if (next) {
        expiry = setTimeout(() => setEstimate(null), next.expires - Date.now());
      }
      retry = setTimeout(refresh, refreshMilliseconds);
    }

    void refresh();
    return () => {
      lifetime.abort();
      clearTimeout(retry);
      clearTimeout(expiry);
    };
  }, []);

  return (
    <section className="section" aria-labelledby="camera-snow-estimate-heading">
      <div className="section-heading">
        <div>
          <h2 id="camera-snow-estimate-heading">
            カメラ推定・暫定（奥の縁の中央）
          </h2>
          <p>屋根中央付近の実測を基準に換算</p>
        </div>
      </div>
      <div className={styles.reading} role="status" aria-atomic="true">
        {estimate === "loading" ? (
          <p>カメラ推定を読み込んでいます…</p>
        ) : estimate === null ? (
          <p>推定できません</p>
        ) : (
          <>
            <p className={styles.value}>
              <strong>{formatValue(estimate.depthCm)} cm</strong>
            </p>
            <p>
              撮影時刻{" "}
              <time dateTime={estimate.observedAt}>
                {formatTime(estimate.observedAt, "medium")}
              </time>
              {"（日本時間）"}
            </p>
            {estimate.extrapolated && <p>校正点を超えた参考値です。</p>}
          </>
        )}
      </div>
    </section>
  );
}
