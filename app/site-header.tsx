import Link from "next/link";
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
        <Link
          className="brand"
          href="/"
          prefetch={false}
          aria-label="ユキミル 概要"
        >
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
            {/* Lucide Snowflake (ISC), see public/lucide-license.txt. */}
            <path d="m10 20-1.25-2.5L6 18" />
            <path d="M10 4 8.75 6.5 6 6" />
            <path d="m14 20 1.25-2.5L18 18" />
            <path d="m14 4 1.25 2.5L18 6" />
            <path d="m17 21-3-6h-4" />
            <path d="m17 3-3 6 1.5 3" />
            <path d="M2 12h6.5L10 9" />
            <path d="m20 10-1.5 2 1.5 2" />
            <path d="M22 12h-6.5L14 15" />
            <path d="m4 10 1.5 2L4 14" />
            <path d="m7 21 3-6-1.5-3" />
            <path d="m7 3 3 6h4" />
          </svg>
          ユキミル
        </Link>
        <nav className="site-navigation" aria-label="サイト内の移動">
          {navigation.map((item) => (
            <Link
              key={item.page}
              href={item.href}
              prefetch={false}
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
        <TutorialTrigger />
      </div>
    </header>
  );
}
