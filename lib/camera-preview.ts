import type { Sample, Source } from "./dashboard";

export type CameraCell = {
  row: number;
  column: number;
  valid_fraction: number;
  snow_fraction: number | null;
};

export type CameraFrame = {
  schema_version: 1;
  device_id: string;
  source: Source;
  footage: "synthetic" | "recording" | "capture";
  session_id?: string;
  capture_id?: string;
  observed_at: string;
  frame_index: number;
  frame_count: number;
  calibration_version: string;
  model_version: string;
  cells: CameraCell[];
  image_png_base64: string;
};

export type FrameRequest = number | "latest";
const captureId = /^[0-9a-f]{32}$/;

function fraction(value: unknown) {
  return typeof value === "number" && value >= 0 && value <= 1;
}

export function localCameraOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" &&
      (url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
      url.port !== "" &&
      url.origin === value
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export async function fetchCameraFrame(
  origin: string,
  index: FrameRequest,
  signal: AbortSignal,
): Promise<CameraFrame> {
  const response = await fetch(`${origin}/api/v1/preview?frame=${index}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error("Camera frame unavailable");
  const frame: CameraFrame | null = await response.json();
  if (
    !frame ||
    frame.schema_version !== 1 ||
    (frame.source !== "simulation" && frame.source !== "measured") ||
    (frame.footage !== "synthetic" &&
      frame.footage !== "recording" &&
      frame.footage !== "capture") ||
    (frame.footage === "capture" &&
      (typeof frame.session_id !== "string" ||
        !captureId.test(frame.session_id) ||
        typeof frame.capture_id !== "string" ||
        !captureId.test(frame.capture_id))) ||
    (frame.source === "measured" && frame.footage !== "capture") ||
    !Number.isInteger(frame.frame_index) ||
    frame.frame_index < 0 ||
    !Number.isInteger(frame.frame_count) ||
    frame.frame_count <= frame.frame_index ||
    frame.frame_index !==
      (index === "latest" ? frame.frame_count - 1 : index) ||
    typeof frame.device_id !== "string" ||
    typeof frame.calibration_version !== "string" ||
    typeof frame.model_version !== "string" ||
    typeof frame.observed_at !== "string" ||
    !Number.isFinite(Date.parse(frame.observed_at)) ||
    typeof frame.image_png_base64 !== "string" ||
    !frame.image_png_base64.startsWith("iVBORw0KGgo") ||
    !Array.isArray(frame.cells) ||
    frame.cells.length !== 9 ||
    !Array.from(frame.cells).every(
      (cell, position) =>
        cell?.row === Math.floor(position / 3) + 1 &&
        cell.column === (position % 3) + 1 &&
        fraction(cell.valid_fraction) &&
        (cell.snow_fraction === null || fraction(cell.snow_fraction)),
    )
  ) {
    throw new Error("Invalid camera frame");
  }
  return frame;
}

export function piPairing(
  frame: CameraFrame,
  sample: Sample | null,
  stale: boolean,
) {
  if (!sample) return "照合できるPi計測がありません";
  if (sample.device_id !== frame.device_id || sample.source !== frame.source) {
    return "Pi計測と機器IDまたはデータ種別が異なります";
  }
  if (stale) return "Pi計測が古いため照合を保留しています";
  const difference = Math.abs(
    Date.parse(frame.observed_at) - Date.parse(sample.observed_at),
  );
  if (!Number.isFinite(difference) || difference > 60_000) {
    return "Pi計測との観測時刻が一致しません";
  }
  const seconds = new Intl.NumberFormat("ja", {
    maximumFractionDigits: 3,
  }).format(difference / 1000);
  return `Pi計測と照合済み（時刻差 ${seconds} 秒）`;
}
