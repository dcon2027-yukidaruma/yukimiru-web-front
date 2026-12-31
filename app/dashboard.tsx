"use client";

import { useState } from "react";
import { RoofVisual } from "./roof-visual";
import { CameraPreview } from "./camera-preview";
import { localCameraOrigin } from "../lib/camera-preview";
import { SnowOutlook } from "./weather-forecast";
import { SnowRemovalRecommendation } from "./snow-removal-recommendation";
import { MeasurementPage, MeasurementStatus } from "./measurement-page";
import { Skeleton } from "./skeleton";
import { useDashboard } from "../lib/use-dashboard";
import { useMeasuredLoadCalibrations } from "../lib/load-cell-calibration-storage";
import { ReadingHighlights, SensorReadings } from "./dashboard-readings";
import type { OutlookRange } from "../lib/weather";
import {
  type Dashboard,
  type Source,
  deviceId,
  formatTime,
} from "../lib/dashboard";

export function DashboardPage() {
  const [range, setRange] = useState<OutlookRange>("24h");
  return (
    <MeasurementPage
      page="dashboard"
      renderContent={(source, demo) => (
        <DashboardContent
          source={source}
          demo={demo}
          range={range}
          onRangeChange={setRange}
        />
      )}
    />
  );
}

function DashboardContent({
  source,
  demo,
  range,
  onRangeChange,
}: {
  source: Source;
  demo: { data: Dashboard | null } | null;
  range: OutlookRange;
  onRangeChange: (range: OutlookRange) => void;
}) {
  const recorded = useDashboard(source, undefined, !demo);
  const loadCalibrations = useMeasuredLoadCalibrations(source);
  const { data, error, live } = demo
    ? { data: demo.data, error: false, live: false }
    : recorded;
  const disconnected = error && !live;
  const loading = !data && !error;
  const showReadings = !!data || loading;
  const showingPreviousReading = disconnected || data?.stale === true;
  const cameraOrigin =
    process.env.NODE_ENV === "development"
      ? localCameraOrigin(process.env.NEXT_PUBLIC_EK_RA8P1_URL)
      : null;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>屋根雪のようす</h1>
          <p>
            {demo ? "サンプル日時" : "最終計測"}{" "}
            <strong>
              {loading ? (
                <Skeleton width="12em" />
              ) : data?.latest ? (
                formatTime(data.latest.observed_at)
              ) : (
                "未取得"
              )}
            </strong>
          </p>
        </div>
      </div>
      <MeasurementStatus data={data} error={error} live={live} />
      <RoofVisual
        data={data}
        source={source}
        disconnected={disconnected}
        demo={!!demo}
        loadCellsCalibrated={
          !!loadCalibrations.hx711_10kg && !!loadCalibrations.hx711_5kg
        }
      />
      {cameraOrigin && (
        <CameraPreview
          origin={cameraOrigin}
          source={source}
          sample={demo ? null : (data?.latest ?? null)}
          stale={showingPreviousReading}
        />
      )}
      {showReadings && (
        <ReadingHighlights
          data={data}
          showingPreviousReading={showingPreviousReading}
        />
      )}
      <SnowOutlook
        range={range}
        onRangeChange={onRangeChange}
        plateData={
          source === "measured" && deviceId === "roof-01"
            ? disconnected
              ? null
              : (data ?? null)
            : undefined
        }
        sampleAt={demo ? (demo.data?.server_time ?? null) : undefined}
      />
      {(!demo || demo.data) && (
        <SnowRemovalRecommendation source={source} demo={!!demo} />
      )}
      {showReadings && (
        <SensorReadings
          data={data}
          demo={!!demo}
          calibrations={loadCalibrations}
          showingPreviousReading={showingPreviousReading}
        />
      )}
    </>
  );
}
