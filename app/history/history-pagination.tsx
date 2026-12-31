"use client";

import { Fragment, useSyncExternalStore } from "react";
import ChevronLeftBold from "@openameba/spindle-ui/Icon/ChevronLeftBold";
import ChevronRightBold from "@openameba/spindle-ui/Icon/ChevronRightBold";
import styles from "./history.module.css";

const compactMediaQuery = "(max-width: 560px)";

function subscribeToViewport(callback: () => void) {
  const media = window.matchMedia?.(compactMediaQuery);
  media?.addEventListener("change", callback);
  return () => media?.removeEventListener("change", callback);
}

function isCompactViewport() {
  return window.matchMedia?.(compactMediaQuery).matches ?? false;
}

function isCompactServerViewport() {
  return false;
}

function pageNumbers(current: number, total: number, limit: number) {
  if (total <= limit) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const middleCount = limit - 2;
  const middleStart = Math.min(
    Math.max(current - Math.floor(middleCount / 2), 2),
    total - middleCount,
  );
  return [
    1,
    ...Array.from({ length: middleCount }, (_, index) => middleStart + index),
    total,
  ];
}

export function HistoryPagination({
  page,
  pages,
  start,
  end,
  total,
  onPageChange,
}: {
  page: number;
  pages: number;
  start: number;
  end: number;
  total: number | null;
  onPageChange: (page: number) => void;
}) {
  const compact = useSyncExternalStore(
    subscribeToViewport,
    isCompactViewport,
    isCompactServerViewport,
  );
  const current = page + 1;
  const numbers = pageNumbers(current, pages, compact ? 3 : 7);

  return (
    <div className={total ? styles.pagination : undefined}>
      {total !== null && pages > 1 && (
        <nav
          className={styles.paginationControls}
          aria-label="記録のページネーション"
        >
          <button
            type="button"
            aria-label="前へ"
            disabled={current === 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeftBold aria-hidden="true" focusable="false" />
          </button>
          {numbers.map((number, index) => (
            <Fragment key={number}>
              {index > 0 && number > numbers[index - 1] + 1 && (
                <span className={styles.paginationEllipsis} aria-hidden="true">
                  …
                </span>
              )}
              <button
                type="button"
                aria-label={`${number}ページ目`}
                aria-current={number === current ? "page" : undefined}
                onClick={() => onPageChange(number - 1)}
              >
                {number}
              </button>
            </Fragment>
          ))}
          <button
            type="button"
            aria-label="次へ"
            disabled={current === pages}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRightBold aria-hidden="true" focusable="false" />
          </button>
        </nav>
      )}
      <p
        aria-live="polite"
        aria-atomic="true"
        className={total === 0 ? "empty" : undefined}
      >
        {total === null
          ? null
          : total === 0
            ? "該当する記録がありません。"
            : `${start}–${end} / ${total}件`}
      </p>
    </div>
  );
}
