import { useSyncExternalStore } from "react";
import type { Source } from "./dashboard";
import { deviceId } from "./dashboard";
import {
  parseSnowDepthCalibration,
  type SnowDepthCalibration,
} from "./snow-depth";

const changed = "yukimiru-snow-depth-calibration-changed";

function storageKey(source: Source) {
  return `yukimiru:snow-depth:v1:${deviceId}:${source}`;
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(changed, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(changed, onChange);
  };
}

function read(source: Source): string | null {
  try {
    return window.localStorage.getItem(storageKey(source));
  } catch {
    return null;
  }
}

export function storeRoofCalibration(
  source: Source,
  calibration: SnowDepthCalibration | null,
) {
  if (calibration)
    window.localStorage.setItem(
      storageKey(source),
      JSON.stringify(calibration),
    );
  else window.localStorage.removeItem(storageKey(source));
  window.dispatchEvent(new Event(changed));
}

export function useRoofCalibration(
  source: Source,
): SnowDepthCalibration | null {
  const serialized = useSyncExternalStore(
    subscribe,
    () => read(source),
    () => null,
  );
  if (serialized === null) return null;
  try {
    const value = parseSnowDepthCalibration(JSON.parse(serialized));
    return value?.deviceId === deviceId && value.source === source
      ? value
      : null;
  } catch {
    return null;
  }
}
