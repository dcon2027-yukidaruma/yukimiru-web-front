import { useMemo, useSyncExternalStore } from "react";
import { deviceId, type LoadCellId, type Source } from "./dashboard";
import {
  emptyLoadCellCalibrations,
  parseLoadCellCalibration,
  type LoadCellCalibration,
  type LoadCellCalibrations,
} from "./load-cell-calibration";

const changed = "yukimiru-load-cell-calibration-changed";

function storageKey(sensor: LoadCellId) {
  return `yukimiru:load-cell:v1:${deviceId}:measured:${sensor}`;
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(changed, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(changed, onChange);
  };
}

function read(sensor: LoadCellId): string | null {
  try {
    return window.localStorage.getItem(storageKey(sensor));
  } catch {
    return null;
  }
}

export function storeLoadCellCalibration(
  sensor: LoadCellId,
  calibration: LoadCellCalibration | null,
) {
  if (calibration)
    window.localStorage.setItem(
      storageKey(sensor),
      JSON.stringify(calibration),
    );
  else window.localStorage.removeItem(storageKey(sensor));
  window.dispatchEvent(new Event(changed));
}

export function useLoadCellCalibration(
  sensor: LoadCellId,
): LoadCellCalibration | null {
  const serialized = useSyncExternalStore(
    subscribe,
    () => read(sensor),
    () => null,
  );
  return useMemo(() => {
    if (serialized === null) return null;
    try {
      const settings = parseLoadCellCalibration(JSON.parse(serialized));
      return settings?.deviceId === deviceId && settings.sensorId === sensor
        ? settings
        : null;
    } catch {
      return null;
    }
  }, [serialized, sensor]);
}

export function useMeasuredLoadCalibrations(
  source: Source,
): LoadCellCalibrations {
  const ten = useLoadCellCalibration("hx711_10kg");
  const five = useLoadCellCalibration("hx711_5kg");
  return useMemo(
    () =>
      source === "measured"
        ? { hx711_10kg: ten, hx711_5kg: five }
        : emptyLoadCellCalibrations,
    [source, ten, five],
  );
}
