import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  deviceId,
  loadCellCapacity,
  type Dashboard,
  type LoadCellId,
} from "../lib/dashboard";
import { calibrationTimestamp } from "../lib/freshness";
import {
  currentLoadCellReading,
  countsRange,
  isCalibrationCounts,
  parseLoadCellCalibration,
  type LoadCellCalibration,
} from "../lib/load-cell-calibration";
import {
  storeLoadCellCalibration,
  useLoadCellCalibration,
} from "../lib/load-cell-calibration-storage";

type Field = "zero" | "weight" | "loaded";
type FormError = { field: Field | null; message: string };

function followsZeroCapture(observedAt: string, zeroCapturedAt: string | null) {
  return (
    zeroCapturedAt === null ||
    Date.parse(observedAt) > Date.parse(zeroCapturedAt)
  );
}

function countsError(label: string, value: number) {
  const range = `${countsRange.min + 1}以上${countsRange.max - 1}以下の整数（counts）`;
  const help =
    value <= countsRange.min || value >= countsRange.max
      ? "計測値が上限または下限に達している場合は、再計測してください。"
      : "";
  return `${label}の値には${range}を入力してください。${help}`;
}

function calibrationValidationError(input: LoadCellCalibration): {
  field: Field;
  message: string;
} {
  if (!isCalibrationCounts(input.zeroCounts)) {
    return {
      field: "zero",
      message: countsError("無荷重時", input.zeroCounts),
    };
  }
  const capacity = loadCellCapacity[input.sensorId];
  if (
    !Number.isFinite(input.referenceKg) ||
    input.referenceKg <= 0 ||
    input.referenceKg > capacity
  ) {
    return {
      field: "weight",
      message: `重りの質量は0kgより大きく、${capacity}kg以下にしてください。`,
    };
  }
  return {
    field: "loaded",
    message: isCalibrationCounts(input.loadedCounts)
      ? "無荷重時と荷重時で異なる計測値を取得してください。"
      : countsError("荷重時", input.loadedCounts),
  };
}

export function useLoadCellCalibrationForm(
  sensor: LoadCellId,
  data: Dashboard | null,
  disconnected: boolean,
) {
  const calibration = useLoadCellCalibration(sensor);
  const zeroRef = useRef<HTMLInputElement>(null);
  const loadedRef = useRef<HTMLInputElement>(null);
  const weightRef = useRef<HTMLInputElement>(null);
  const refs = { zero: zeroRef, loaded: loadedRef, weight: weightRef };
  const focusAfterDelete = useRef(false);
  const [zeroCapturedAt, setZeroCapturedAt] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<FormError | null>(null);
  const current = readCurrent();
  const canCaptureLoaded =
    !!current && followsZeroCapture(current.observedAt, zeroCapturedAt);

  useLayoutEffect(() => {
    for (const ref of [zeroRef, loadedRef, weightRef]) {
      if (ref.current) ref.current.value = ref.current.defaultValue;
    }
    setZeroCapturedAt(null);
    if (focusAfterDelete.current) {
      zeroRef.current?.focus();
      focusAfterDelete.current = false;
    }
  }, [calibration]);

  function readCurrent() {
    return currentLoadCellReading(
      data,
      sensor,
      disconnected,
      calibrationTimestamp(),
    );
  }

  function editZero() {
    setZeroCapturedAt(null);
  }

  function resetFeedback() {
    setMessage("");
    setError(null);
  }

  function capture(field: "zero" | "loaded") {
    setMessage("");
    const reading = readCurrent();
    if (
      !reading ||
      (field === "loaded" &&
        !followsZeroCapture(reading.observedAt, zeroCapturedAt))
    ) {
      setError({
        field: null,
        message: "新しい有効な計測値を取得するまでお待ちください。",
      });
      return;
    }
    refs[field].current!.value = String(reading.counts);
    if (field === "zero") {
      loadedRef.current!.value = "";
      setZeroCapturedAt(reading.observedAt);
    }
    setError(null);
    setMessage(
      `${field === "zero" ? "無荷重時" : "荷重時"}の値を取り込みました。`,
    );
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = {
      deviceId,
      sensorId: sensor,
      zeroCounts: zeroRef.current!.valueAsNumber,
      loadedCounts: loadedRef.current!.valueAsNumber,
      referenceKg: weightRef.current!.valueAsNumber,
      calibratedAt: calibrationTimestamp(),
    };
    const settings = parseLoadCellCalibration(input);
    if (!settings) {
      const validation = calibrationValidationError(input);
      setMessage("");
      setError(validation);
      refs[validation.field].current!.focus();
      return;
    }
    try {
      storeLoadCellCalibration(sensor, settings);
      setError(null);
      setMessage("校正を保存しました。実測の荷重をkgで表示します。");
    } catch {
      setMessage("このブラウザーに設定を保存できませんでした。");
    }
  }

  function clear() {
    try {
      storeLoadCellCalibration(sensor, null);
      focusAfterDelete.current = true;
      setError(null);
      setMessage("校正を削除しました。");
    } catch {
      setMessage("このブラウザーの設定を削除できませんでした。");
    }
  }

  return {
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
  };
}
