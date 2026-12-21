import { formatValue } from "./dashboard";
import type { SnowDepthResult } from "./snow-depth";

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
