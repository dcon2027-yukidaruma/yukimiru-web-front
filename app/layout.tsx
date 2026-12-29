import type { Metadata } from "next";
import type { ReactNode } from "react";
import "ameba-color-palette.css/ameba-color-palette.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-font.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-spacing-desktop.css";
import "@openameba/spindle-ui/Button/Button.css";
import "@openameba/spindle-ui/NavigationTab/index.css";
import "@openameba/spindle-ui/SegmentedControl/SegmentedControl.css";
import "@openameba/spindle-ui/InlineNotification/InlineNotification.css";
import "./globals.css";
import { MeasurementSourceProvider } from "./measurement-page";
import { TutorialProvider } from "./first-visit-tour";
import { tutorialBootstrap } from "./first-visit-tour-bootstrap";

export const metadata: Metadata = {
  title: "ユキミル | 屋根雪モニター",
  description: "屋根雪の観測値と降雪・除雪の見通しを確認できます。",
  robots: { index: false },
  other: {
    "agent:endpoint": "https://yukimiru.iy0306.com/.well-known/search",
    "agent:instructions":
      "Search Yukimiru usage instructions with the q parameter.",
  },
  metadataBase: new URL("https://yukimiru.iy0306.com"),
  openGraph: {
    title: "ユキミル | 屋根雪モニター",
    description:
      "屋根雪の計測データと積雪深、降雪・除雪の見通しを確認できます。",
    url: "/",
    siteName: "ユキミル",
    locale: "ja_JP",
    type: "website",
    images: [
      {
        url: "/social-card.png?v=lucide",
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
      "屋根雪の計測データと積雪深、降雪・除雪の見通しを確認できます。",
    images: [
      {
        url: "/social-card.png?v=lucide",
        alt: "ユキミルのロゴ",
      },
    ],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja" suppressHydrationWarning>
      <body>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: This fixed script only reads the local tour preference before first paint.
          dangerouslySetInnerHTML={{ __html: tutorialBootstrap }}
        />
        <TutorialProvider>
          <MeasurementSourceProvider>{children}</MeasurementSourceProvider>
        </TutorialProvider>
      </body>
    </html>
  );
}
