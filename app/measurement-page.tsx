"use client";

import {
  createContext,
  useContext,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { UnderlineTab } from "@openameba/spindle-ui/NavigationTab";
import { InlineNotification } from "@openameba/spindle-ui";
import type { Dashboard, Source } from "../lib/dashboard";
import { SiteHeader } from "./site-header";
import { LoadingStatus } from "./skeleton";

const sourceOptions = [
  { id: "simulation", label: "デモ・再生" },
  { id: "measured", label: "実測" },
];

const MeasurementSourceContext = createContext<{
  source: Source;
  setSource: (source: Source) => void;
} | null>(null);

export function MeasurementSourceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [source, setSource] = useState<Source>(() =>
    process.env.NEXT_PUBLIC_ENVIRONMENT === "production"
      ? "measured"
      : "simulation",
  );
  return (
    <MeasurementSourceContext.Provider value={{ source, setSource }}>
      {children}
    </MeasurementSourceContext.Provider>
  );
}

export function MeasurementPage({
  page,
  Content,
}: {
  page: "dashboard" | "history";
  Content: ComponentType<{ source: Source }>;
}) {
  const selection = useContext(MeasurementSourceContext);
  if (!selection) throw new Error("MeasurementSourceProvider is required");
  const { source, setSource } = selection;
  return (
    <div className="shell">
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <SiteHeader page={page} />
      <main id="main">
        <div
          className="source-tabs"
          role="group"
          aria-label="計測データの切り替え"
        >
          <div className="source-tabs-inner">
            <UnderlineTab
              defaultSelectedId={source}
              options={sourceOptions}
              onClick={(_, id) => setSource(id as Source)}
            />
          </div>
        </div>
        <div
          className="content"
          key={source}
          id={`${source}-tabpanel`}
          role="tabpanel"
          aria-labelledby={source}
        >
          <Content source={source} />
        </div>
        <div
          id={`${source === "measured" ? "simulation" : "measured"}-tabpanel`}
          role="tabpanel"
          aria-labelledby={source === "measured" ? "simulation" : "measured"}
          hidden
        />
      </main>
    </div>
  );
}

export function MeasurementStatus({
  data,
  error,
}: {
  data: Dashboard | null;
  error: boolean;
}) {
  return (
    <>
      {error && (
        <div className="error-notice">
          <InlineNotification.Frame visible variant="error" role="alert">
            <InlineNotification.Text>
              <InlineNotification.Title>
                データを取得できませんでした。
              </InlineNotification.Title>
              <InlineNotification.Description>
                {data
                  ? "前回取得したデータを表示しています。"
                  : "通信環境やサーバーをご確認ください。"}
              </InlineNotification.Description>
            </InlineNotification.Text>
          </InlineNotification.Frame>
        </div>
      )}
      {!data && !error && (
        <LoadingStatus>データを読み込んでいます…</LoadingStatus>
      )}
    </>
  );
}
