"use client";

import { useEffect, useState } from "react";
import type { Sample } from "./dashboard";

export function useHistoryPage(latest: Sample[] | undefined, loading: boolean) {
  const [snapshot, setSnapshot] = useState<{
    page: number;
    samples: Sample[];
    auto: boolean;
  } | null>(null);

  useEffect(() => {
    if (loading || !latest || (snapshot && !snapshot.auto)) return;
    const onScroll = () => {
      if (window.scrollY > 0) {
        if (!snapshot && latest.length)
          setSnapshot({ page: 0, samples: latest, auto: true });
      } else if (snapshot) setSnapshot(null);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [latest, loading, snapshot]);

  const samples = snapshot?.samples ?? latest ?? [];
  const pending =
    !!latest &&
    samples !== latest &&
    (samples.length !== latest.length ||
      samples.some(
        (sample, i) => sample.observed_at !== latest[i].observed_at,
      ));

  function onPageChange(page: number) {
    // Keep both sides of each page boundary intact, even when paging back.
    setSnapshot(page === 0 && !pending ? null : { page, samples, auto: false });
  }

  function resetPage() {
    setSnapshot(null);
  }

  return {
    samples,
    page: snapshot?.page ?? 0,
    onPageChange,
    pending,
    autoApply: snapshot?.auto,
    resetPage,
  };
}
