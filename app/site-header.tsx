import Link from "next/link";

type Page = "dashboard" | "history" | "settings";

const navigation: { page: Page; href: string; label: string; icon: string }[] =
  [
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
      icon: "M4 3v17h17M7 14l5-5 4 3 5-6",
    },
    {
      page: "settings",
      href: "/settings/",
      label: "設定",
      icon: "M10 3h4l1 3 3 1 3 3-1 2 1 2-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-2-1-2 3-3 3-1Z",
    },
  ];

export function SiteHeader({ page }: { page: Page }) {
  return (
    <header className="site-header">
      <div className="site-nav">
        <Link className="brand" href="/" aria-label="ユキミル 概要">
          <span className="brand-mark" aria-hidden="true">
            ❄
          </span>
          ユキミル
        </Link>
        <nav className="site-navigation" aria-label="サイト内の移動">
          {navigation.map((item) => (
            <Link
              key={item.page}
              href={item.href}
              aria-current={page === item.page ? "page" : undefined}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={item.icon} />
                {item.page === "settings" && <circle cx="12" cy="12" r="3" />}
              </svg>
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
