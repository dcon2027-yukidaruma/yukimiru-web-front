import { useEffect, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { fetchHistoryDashboard, type Dashboard } from "../../lib/dashboard";
import { formatHistoryTime, type HistoryRecord } from "../../lib/history";
import styles from "./history.module.css";

function formatBoundary(date: string) {
  const micros = date
    .match(/\.(\d+)/)?.[1]
    .slice(0, 6)
    .replace(/0+$/, "");
  return formatHistoryTime(date) + (micros ? "." + micros : "");
}

export function useHistoryWindow(
  data: Dashboard | null,
  start: string,
  end: string,
  onNavigate: () => void,
) {
  const [older, setOlder] = useState<Dashboard | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed" | "empty">(
    "idle",
  );
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    setOlder(null);
    setStatus("idle");
    onNavigate();
  }

  async function loadOlder(before: string) {
    if (!data) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    try {
      const result = await fetchHistoryDashboard(
        data.source,
        controller.signal,
        start,
        end,
        { before },
      );
      if (controller.signal.aborted) return;
      if (!result.history.length) {
        setStatus("empty");
        return;
      }
      setOlder(result);
      setStatus("idle");
      onNavigate();
    } catch {
      if (!controller.signal.aborted) setStatus("failed");
    }
  }

  return { current: older ?? data, isOlder: !!older, status, loadOlder, reset };
}

export function HistoryWindowControls({
  records,
  selection,
}: {
  records: HistoryRecord[];
  selection: ReturnType<typeof useHistoryWindow>;
}) {
  const { current, isOlder, status, loadOlder, reset } = selection;
  if (!current || !records.length || (!isOlder && !current.history_limited))
    return null;
  const oldest = records[0].date;
  const newest = records.at(-1)!.date;
  return (
    <div className={styles.historyWindow}>
      <p role="status">
        グラフと集計の対象は{formatBoundary(oldest)}〜{formatBoundary(newest)}
        （日本時間）の
        {records.length.toLocaleString("ja-JP")}件です。
        {status === "loading" && "古い記録を読み込んでいます…"}
        {status === "empty" && "これより古い記録はありません。"}
      </p>
      {status === "failed" && (
        <p role="alert" className={styles.stale}>
          古い記録を取得できませんでした。もう一度お試しください。
        </p>
      )}
      {current.history_limited && (
        <Button
          type="button"
          variant="outlined"
          size="medium"
          disabled={status === "loading"}
          onClick={() => loadOlder(oldest)}
        >
          {status === "empty" ? "古い記録を再確認" : "さらに古い記録を表示"}
        </Button>
      )}
      {isOlder && (
        <Button type="button" variant="outlined" size="medium" onClick={reset}>
          期間内の最新の記録に戻る
        </Button>
      )}
    </div>
  );
}
