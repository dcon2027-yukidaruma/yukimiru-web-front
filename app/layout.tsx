import type { Metadata } from "next";
import type { ReactNode } from "react";
import "ameba-color-palette.css/ameba-color-palette.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-font.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-spacing-desktop.css";
import "@openameba/spindle-ui/Button/Button.css";
import "@openameba/spindle-ui/Form/InputLabel.css";
import "@openameba/spindle-ui/Form/InvalidMessage.css";
import "@openameba/spindle-ui/Form/TextField.css";
import "@openameba/spindle-ui/NavigationTab/index.css";
import "@openameba/spindle-ui/SegmentedControl/SegmentedControl.css";
import "@openameba/spindle-ui/Table/Table.css";
import "@openameba/spindle-ui/TextLink/TextLink.css";
import "@openameba/spindle-ui/InlineNotification/InlineNotification.css";
import "./globals.css";
import { MeasurementSourceProvider } from "./measurement-page";
import { TutorialProvider } from "./first-visit-tour";

export const metadata: Metadata = {
  title: "ユキミル | 屋根雪モニター",
  description: "屋根雪の観測値と降雪・除雪の見通しを確認できます。",
  robots: { index: false },
  metadataBase: new URL("https://yukimiru.iy0306.com"),
  openGraph: {
    title: "ユキミル | 屋根雪モニター",
    description:
      "屋根雪の計測データと積雪深（推定）、降雪・除雪の見通しを確認できます。",
    url: "/",
    siteName: "ユキミル",
    locale: "ja_JP",
    type: "website",
    images: [
      {
        url: "/social-card.png?v=logo",
        width: 1200,
        height: 630,
        alt: "ユキミルのロゴ",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ユキミル | 屋根雪モニター",
    description:
      "屋根雪の計測データと積雪深（推定）、降雪・除雪の見通しを確認できます。",
    images: [
      {
        url: "/social-card.png?v=logo",
        alt: "ユキミルのロゴ",
      },
    ],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <TutorialProvider>
          <MeasurementSourceProvider>{children}</MeasurementSourceProvider>
        </TutorialProvider>
      </body>
    </html>
  );
}
