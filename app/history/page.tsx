import type { Metadata } from "next";
import "@openameba/spindle-ui/Table/Table.css";
import { HistoryPage } from "./history-page";

export const metadata: Metadata = {
  title: "計測の履歴 | ユキミル",
  description: "屋根雪センサーの計測履歴を表示します。",
};

export default function Page() {
  return <HistoryPage />;
}
