import Link from "next/link";
import { deviceId } from "../lib/dashboard";
import { TutorialTrigger } from "./first-visit-tour";

type Page = "dashboard" | "history" | "settings";

const navigation: {
  page: Page;
  href: string;
  label: string;
  icon: string;
  filledIcon?: string;
}[] = [
  {
    page: "dashboard",
    href: "/",
    label: "概要",
    icon: "M3 11 12 3l9 8v10h-7v-7h-4v7H3Z",
  },
  {
    page: "history",
    href: "/history/",
    label: "履歴",
    icon: "M7 14l5-5 4 3 5-6",
    filledIcon: "M7 14l5-5 4 3 5-6v11H7Z",
  },
  {
    page: "settings",
    href: "/settings/",
    label: "設定",
    icon: "M10 3h4l1 3 3 1 3 3-1 2 1 2-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-2-1-2 3-3 3-1Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  },
];

export function SiteHeader({ page }: { page: Page }) {
  return (
    <header className="site-header">
      <div className="site-nav">
        <Link className="brand" href="/" aria-label="ユキミル 概要">
          <svg
            className="brand-mark"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M12 2v20M9 4.5l3 3 3-3M9 19.5l3-3 3 3" />
            <path
              d="M12 2v20M9 4.5l3 3 3-3M9 19.5l3-3 3 3"
              transform="rotate(60 12 12)"
            />
            <path
              d="M12 2v20M9 4.5l3 3 3-3M9 19.5l3-3 3 3"
              transform="rotate(120 12 12)"
            />
          </svg>
          ユキミル
        </Link>
        <nav className="site-navigation" aria-label="サイト内の移動">
          {navigation.map((item) => (
            <Link
              key={item.page}
              href={item.href}
              data-tutorial-target={item.page}
              aria-current={page === item.page ? "page" : undefined}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                {item.page === "history" && <path d="M4 3v17h17" fill="none" />}
                <path
                  d={
                    page === item.page
                      ? (item.filledIcon ?? item.icon)
                      : item.icon
                  }
                  fillRule="evenodd"
                />
              </svg>
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <span className="site-device">機器ID {deviceId}</span>
        <TutorialTrigger />
      </div>
    </header>
  );
}
