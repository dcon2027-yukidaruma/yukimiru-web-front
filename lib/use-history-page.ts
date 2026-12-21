"use client";

import { useState } from "react";
import type { Sample } from "./dashboard";

export function useHistoryPage() {
  const [snapshot, setSnapshot] = useState<{
    page: number;
    samples: Sample[];
  } | null>(null);

  function getPage(latest: Sample[]) {
    const samples = snapshot?.samples ?? latest;
    const pending =
      samples !== latest &&
      (samples.length !== latest.length ||
        samples.some(
          (sample, i) => sample.observed_at !== latest[i].observed_at,
        ));

    function onPageChange(page: number) {
      // Keep both sides of each page boundary intact, even when paging back.
      setSnapshot(page === 0 && !pending ? null : { page, samples });
    }

    return { samples, page: snapshot?.page ?? 0, onPageChange, pending };
  }

  function resetPage() {
    setSnapshot(null);
  }

  return { getPage, resetPage };
}
