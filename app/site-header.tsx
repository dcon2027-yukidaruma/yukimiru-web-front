"use client";

import { useEffect, useSyncExternalStore } from "react";

const navigation = [
  { id: "main", label: "概要", icon: "M3 11 12 3l9 8v10h-7v-7h-4v7H3Z" },
  {
    id: "candidate-heading",
    label: "除雪候補日",
    icon: "M4 6h16v15H4ZM4 10h16M8 3v6m8-6v6M8 15h3m2 0h3",
  },
  {
    id: "sensors-heading",
    label: "計測値",
    icon: "M5 5h14v14H5ZM9 1v4m6-4v4m-6 14v4m6-4v4M1 9h4m-4 6h4m14-6h4m-4 6h4M9 12h6m-3-3v6",
  },
  { id: "history-heading", label: "履歴", icon: "M4 3v17h17M7 14l5-5 4 3 5-6" },
];

function currentSection() {
  const id = window.location.hash.slice(1);
  return navigation.some((item) => item.id === id) ? id : "main";
}

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function SiteHeader({ page }: { page: "dashboard" | "settings" }) {
  const active = useSyncExternalStore(
    subscribeToHash,
    currentSection,
    () => "main",
  );
  const dashboard = page === "dashboard";
  const dashboardHref = (id: string) => `${dashboard ? "" : "/"}#${id}`;

  useEffect(() => {
    if (!dashboard) return;
    const targetId = currentSection();
    if (targetId === "main" || document.getElementById(targetId)) return;

    // A direct link from settings can target a section loaded with API data.
    // Wait only for that initial target, and give way to subsequent user input.
    const cancellationEvents = [
      "hashchange",
      "pointerdown",
      "touchstart",
      "wheel",
      "keydown",
      "scroll",
    ] as const;
    const observer = new MutationObserver(() => {
      const target = document.getElementById(targetId);
      if (target) {
        stop();
        target.scrollIntoView();
      }
    });
    function stop() {
      observer.disconnect();
      for (const event of cancellationEvents)
        window.removeEventListener(event, stop);
    }
    for (const event of cancellationEvents)
      window.addEventListener(event, stop, { passive: true });
    observer.observe(document.body, { childList: true, subtree: true });
    return stop;
  }, [dashboard]);

  return (
    <header className="site-header">
      <div className="site-nav">
        <a
          className="brand"
          href={dashboardHref("main")}
          aria-label="ユキミル 概要"
        >
          <span className="brand-mark" aria-hidden="true">
            ❄
          </span>
          ユキミル
        </a>
        <nav className="site-navigation" aria-label="サイト内の移動">
          {navigation.map((item) => (
            <a
              key={item.id}
              href={dashboardHref(item.id)}
              aria-current={
                dashboard && active === item.id ? "location" : undefined
              }
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </a>
          ))}
          <a href="/settings/" aria-current={dashboard ? undefined : "page"}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M10 3h4l1 3 3 1 3 3-1 2 1 2-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-2-1-2 3-3 3-1Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>設定</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
