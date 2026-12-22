import type { Metadata } from "next";
import "@openameba/spindle-ui/Form/InputLabel.css";
import "@openameba/spindle-ui/Form/InvalidMessage.css";
import "@openameba/spindle-ui/Form/TextField.css";
import { DataSources } from "../data-sources";
import { LoadCellCalibrationSettings } from "../load-cell-settings";
import { RoofDepthSettings } from "../roof-depth-settings";
import { SiteHeader } from "../site-header";

export const metadata: Metadata = { title: "設定 | ユキミル" };

export default function SettingsPage() {
  return (
    <div className="shell">
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <SiteHeader page="settings" />
      <main id="main" tabIndex={-1} className="content settings-content">
        <h1>設定</h1>
        <section className="section" aria-labelledby="roof-calibration-heading">
          <div className="section-heading">
            <div>
              <h2 id="roof-calibration-heading">積雪深の設定</h2>
              <p>
                鉛直下向きに固定したHC-SR04から、雪のない屋根面までの距離を計測して入力します。設定はこのブラウザーに保存され、保存後の計測から反映します。デモ・再生の設定は再生データに適用され、サンプルデータでは設定済みの基準距離を使用します。
              </p>
            </div>
          </div>
          <div className="roof-calibration-grid">
            <RoofDepthSettings source="measured" />
            <RoofDepthSettings source="simulation" />
          </div>
        </section>
        <LoadCellCalibrationSettings />
        <DataSources />
      </main>
    </div>
  );
}
