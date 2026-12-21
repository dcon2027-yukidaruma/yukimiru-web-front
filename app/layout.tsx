import type { Metadata } from "next";
import type { ReactNode } from "react";
import "ameba-color-palette.css/ameba-color-palette.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-font.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-spacing-desktop.css";
import "@openameba/spindle-ui/Button/Button.css";
import "@openameba/spindle-ui/NavigationTab/index.css";
import "@openameba/spindle-ui/Table/Table.css";
import "@openameba/spindle-ui/TextLink/TextLink.css";
import "@openameba/spindle-ui/InlineNotification/InlineNotification.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ユキミル | 屋根雪モニター",
  description: "屋根雪の観測値と除雪候補日を確認できます。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
