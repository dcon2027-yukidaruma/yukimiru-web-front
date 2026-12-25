import { formatValue } from "../../lib/dashboard";
import { formatHistoryTime } from "../../lib/history";
import type { GraphPoint } from "../../lib/history-view";
import styles from "./history.module.css";

export function HistoryChart({
  points,
  item,
  counts,
}: {
  points: GraphPoint[];
  item: { title: string; unit: string; digits?: number };
  counts?: { valid: number; total: number };
}) {
  const values = points.flatMap((point) =>
    point.value === null ? [] : [point.value],
  );
  const validCount = counts?.valid ?? values.length;
  const recordCount = counts?.total ?? points.length;
  const min = values.reduce((min, value) => Math.min(min, value), Infinity);
  const max = values.reduce((max, value) => Math.max(max, value), -Infinity);
  const flat = max === min;
  const extent = max - min;
  const startTime = Date.parse(points[0]?.date ?? "");
  const timeRange = Date.parse(points.at(-1)?.date ?? "") - startTime;
  const line: string[] = [];
  const dots: string[] = [];
  const radius = points.length > 100 ? 1.5 : 4;
  // Draw the full history with two SVG paths so the number of DOM nodes
  // does not grow with the number of readings.
  for (const [index, point] of points.entries()) {
    if (point.value === null) continue;
    const x =
      timeRange > 0
        ? 30 + ((Date.parse(point.date) - startTime) / timeRange) * 540
        : 300;
    const y = flat ? 90 : 150 - ((point.value - min) / extent) * 120;
    const position = `${x.toFixed(2)} ${y.toFixed(2)}`;
    const connected =
      index > 0 && points[index - 1].value !== null && !point.break_before;
    line.push(`${connected ? "L" : "M"}${position}`);
    // A zero-length segment with a round, non-scaling stroke stays circular.
    dots.push(`M${position}h0`);
  }

  return (
    <>
      <ul className={styles.summary} aria-label="計測の集計">
        <li>
          有効な計測値
          <strong>
            {validCount}
            <small>件</small>
          </strong>
        </li>
        <li>
          取得できなかった計測値
          <strong>
            {recordCount - validCount}
            <small>件</small>
          </strong>
        </li>
        <li>
          最小値
          <strong>
            {formatValue(values.length ? min : null, item.digits)}
            {values.length > 0 && <small>{item.unit}</small>}
          </strong>
        </li>
        <li>
          最大値
          <strong>
            {formatValue(values.length ? max : null, item.digits)}
            {values.length > 0 && <small>{item.unit}</small>}
          </strong>
        </li>
      </ul>
      <div className="chart">
        <div className="chart-title">
          <h3>{item.title}</h3>
          <span>{item.unit}</span>
        </div>
        {values.length > 0 ? (
          <>
            <div className="chart-visual">
              <div className={`chart-axis ${flat ? "flat" : ""}`}>
                <span>{formatValue(max, item.digits)}</span>
                {!flat && <span>{formatValue(min, item.digits)}</span>}
              </div>
              <svg
                viewBox="0 0 600 180"
                preserveAspectRatio="none"
                role="img"
                aria-label={`${item.title}の計測値グラフ。欠測は接続しません。`}
              >
                <line x1="30" y1="30" x2="570" y2="30" className="grid-line" />
                <line
                  x1="30"
                  y1="150"
                  x2="570"
                  y2="150"
                  className="grid-line"
                />
                <path d={line.join(" ")} className="plot-line" />
                <path
                  d={dots.join(" ")}
                  className="plot-dot"
                  strokeWidth={radius * 2}
                />
              </svg>
            </div>
            <div className="time-axis">
              <span>{formatHistoryTime(points[0].date)}</span>
              <span>{formatHistoryTime(points.at(-1)!.date)}</span>
            </div>
          </>
        ) : (
          <p className="empty">表示できる履歴がありません。</p>
        )}
      </div>
    </>
  );
}
