import type { Dashboard, SensorState } from "./dashboard";
import { formatValue, sensorState, stateLabels } from "./dashboard";
import type { SnowDepthResult } from "./snow-depth";
export type RoofMode = "snow" | "sensors";

export type RoofMarker = {
  id: string;
  label: string;
  description: string;
  position: [number, number, number];
};

/** Positions are an explanatory schematic rather than installation measurements. */
export const roofMarkers: RoofMarker[] = [
  {
    id: "pi",
    label: "Raspberry Pi",
    description:
      "各センサーを接続し、計測データを収集する本体。屋根裏への設置を想定しています。",
    position: [1.3, 4.0, 2.4],
  },
  {
    id: "hx711_10kg",
    label: "ロードセル 10kg用",
    description:
      "屋根に加わる荷重を計測するロードセル。屋根支持部への設置を想定しています。",
    position: [-2.4, 3.85, 2.75],
  },
  {
    id: "hx711_5kg",
    label: "ロードセル 5kg用",
    description:
      "屋根に加わる荷重を計測するロードセル。屋根支持部への設置を想定しています。",
    position: [2.4, 3.85, 2.75],
  },
  {
    id: "hc_sr04",
    label: "超音波距離",
    description:
      "HC-SR04で距離を計測。校正済みの基準距離との差から積雪深を算出します。",
    position: [-1.2, 5.78, 2.0],
  },
  {
    id: "uart",
    label: "防水超音波距離",
    description: "SEN0598で距離を計測。積雪深の基準距離は未校正です。",
    position: [-2.0, 4.65, -0.2],
  },
  {
    id: "am2302",
    label: "気温・湿度",
    description: "AM2302で周辺の気温と湿度を計測します。",
    position: [3.15, 3.0, 0.6],
  },
  {
    id: "ds18b20",
    label: "防水温度",
    description: "DS18B20で温度を計測します。",
    position: [1.0, 5.22, -1.7],
  },
  {
    id: "ads1115",
    label: "曲げ・反射センサー",
    description: "ADS1115に接続された曲げ・反射センサーの値を計測します。",
    position: [2.0, 4.4, 1.2],
  },
];

export function markerStatus(
  marker: RoofMarker,
  data: Dashboard | null,
  disconnected: boolean,
): { label: string; state: SensorState | "neutral" } {
  if (!data?.latest) return { label: "未取得", state: "missing" };
  if (disconnected || data.stale)
    return { label: "更新なし・要確認", state: "neutral" };
  if (marker.id === "pi") return { label: "計測データあり", state: "ok" };
  const state = sensorState(data, marker.id);
  return { state, label: stateLabels[state] };
}

export function roofDepth(snow: SnowDepthResult): {
  label: string;
  message: string;
} {
  if (snow.status === "available" && snow.depthCm !== null)
    return {
      label: `${formatValue(snow.depthCm, 2)} cm`,
      message: "超音波による1点の推定値です。",
    };
  switch (snow.status) {
    case "unconfigured":
      return {
        label: "未校正",
        message: "無積雪時の基準距離を設定してください。",
      };
    case "awaiting_reading":
      return { label: "計測待ち", message: "設定後の計測から反映します。" };
    case "stale":
      return {
        label: "更新なし",
        message: "新しい計測値の取得を待っています。",
      };
    case "out_of_range":
      return {
        label: "要確認",
        message: "計測距離が校正した範囲を外れています。",
      };
  }
  return {
    label: "未取得",
    message: "有効な超音波距離を取得できませんでした。",
  };
}
