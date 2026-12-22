"use client";

import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { UnderlineTab } from "@openameba/spindle-ui/NavigationTab";
import { InlineNotification } from "@openameba/spindle-ui/InlineNotification";
import type { Dashboard, Source } from "../lib/dashboard";
import { createDemoDashboard } from "../lib/demo-dashboard";
import { SiteHeader } from "./site-header";
import { LoadingStatus } from "./skeleton";

const sourceOptions = [
  { id: "simulation", label: "デモ・再生" },
  { id: "measured", label: "実測" },
];

type DemoSelection = { data: Dashboard | null };

const replayPreference = "yukimiru-replay-mode";

const MeasurementSourceContext = createContext<{
  source: Source;
  setSource: (source: Source) => void;
  replay: boolean;
  setReplay: (replay: boolean) => void;
  demoData: Dashboard | null;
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
  const [replay, setReplay] = useState(false);
  const [demoData, setDemoData] = useState<Dashboard | null>(null);
  useEffect(() => {
    try {
      setReplay(sessionStorage.getItem(replayPreference) === "1");
    } catch {
      // The selection can still be used when browser storage is unavailable.
    }
  }, []);

  // The sample data is only needed when the user selects demo mode.
  useEffect(() => {
    if (source === "simulation" && !replay && !demoData) {
      setDemoData(createDemoDashboard(new Date()));
    }
  }, [source, replay, demoData]);

  function selectReplay(value: boolean) {
    setReplay(value);
    try {
      sessionStorage.setItem(replayPreference, value ? "1" : "0");
    } catch {
      // Keep the in-memory selection.
    }
  }

  return (
    <MeasurementSourceContext.Provider
      value={{ source, setSource, replay, setReplay: selectReplay, demoData }}
    >
      {children}
    </MeasurementSourceContext.Provider>
  );
}

export function MeasurementPage({
  page,
  renderContent,
}: {
  page: "dashboard" | "history";
  renderContent: (source: Source, demo: DemoSelection | null) => ReactNode;
}) {
  const selection = useContext(MeasurementSourceContext);
  if (!selection) throw new Error("MeasurementSourceProvider is required");
  const { source, setSource, replay, setReplay, demoData } = selection;
  const demo = source === "simulation" && !replay ? { data: demoData } : null;
  return (
    <div className="shell">
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <SiteHeader page={page} />
      <main id="main" tabIndex={-1}>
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
          {source === "simulation" && (
            <div className="demo-mode">
              <label>
                表示データ
                <select
                  value={replay ? "replay" : "demo"}
                  onChange={(event) =>
                    setReplay(event.target.value === "replay")
                  }
                >
                  <option value="demo">サンプルデータ</option>
                  <option value="replay">再生データ</option>
                </select>
              </label>
              {!replay && (
                <p>校正済みを想定した架空の計測データと気象予報です。</p>
              )}
            </div>
          )}
          <Fragment key={demo ? "demo" : source}>
            {renderContent(source, demo)}
          </Fragment>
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
  live = false,
}: {
  data: object | null;
  error: boolean;
  live?: boolean;
}) {
  return (
    <>
      {error && (
        <div className="error-notice">
          <InlineNotification.Frame visible variant="error" role="alert">
            <InlineNotification.Text>
              <InlineNotification.Title>
                {live
                  ? "計測データを同期できませんでした。"
                  : "データを取得できませんでした。"}
              </InlineNotification.Title>
              <InlineNotification.Description>
                {live
                  ? "リアルタイムで受信した最新の計測値を表示しています。過去の計測に抜けがある可能性があります。"
                  : data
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
