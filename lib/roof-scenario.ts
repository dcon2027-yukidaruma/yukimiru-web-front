import type { Dashboard, SensorState } from "./dashboard";
import { sensorState, stateLabels } from "./dashboard";

export const scenarioDepth = {
  min: 0,
  max: 120,
  step: 5,
  initial: 40,
  threshold: 60,
} as const;
export type RoofMode = "snow" | "sensors";

/** A visualization-only condition. The threshold is deliberately a demo assumption. */
export function scenarioStatus(depth: number) {
  return depth >= scenarioDepth.threshold
    ? { label: "仮想基準以上・要検討", caution: true }
    : { label: "仮想基準未満", caution: false };
}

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
      "各センサーを接続し、計測データを収集する本体。屋根裏への設置構想を参考にした模式的な収納位置です。",
    position: [1.3, 4.0, 2.4],
  },
  {
    id: "hx711_10kg",
    label: "ロードセル 10kg用",
    description:
      "屋根に加わる荷重を計測するロードセル。屋根支持部を参考に配置した模式図です。",
    position: [-2.4, 3.85, 2.75],
  },
  {
    id: "hx711_5kg",
    label: "ロードセル 5kg用",
    description:
      "屋根に加わる荷重を計測するロードセル。屋根支持部を参考に配置した模式図です。",
    position: [2.4, 3.85, 2.75],
  },
  {
    id: "hc_sr04",
    label: "超音波距離",
    description:
      "HC-SR04の距離を計測。雪面に向けた支柱を模式表示しています。積雪深の基準距離は未校正です。",
    position: [-1.2, 5.78, 2.0],
  },
  {
    id: "uart",
    label: "防水超音波距離",
    description:
      "SEN0598の距離を計測。積雪深を算出する基準距離は未校正です。位置は模式表示です。",
    position: [-2.0, 4.65, -0.2],
  },
  {
    id: "am2302",
    label: "気温・湿度",
    description: "AM2302で周辺の気温と湿度を計測。軒下の位置は模式表示です。",
    position: [3.15, 3.0, 0.6],
  },
  {
    id: "ds18b20",
    label: "防水温度",
    description: "DS18B20で温度を計測。屋根雪面付近の位置は模式表示です。",
    position: [1.0, 5.22, -1.7],
  },
  {
    id: "ads1115",
    label: "曲げ・反射センサー",
    description:
      "ADS1115に接続された曲げ・反射センサーの値を計測。屋根垂木付近の代表点を模式表示しています。",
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

export function actualDepthStatus(
  data: Dashboard | null,
  disconnected: boolean,
): "未取得" | "未校正" {
  if (!data?.latest || disconnected || data.stale) return "未取得";
  return ["hc_sr04", "uart"].some((id) => {
    const state = sensorState(data, id);
    return state === "ok" || state === "uncalibrated";
  })
    ? "未校正"
    : "未取得";
}
