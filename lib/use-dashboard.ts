"use client";

import { useEffect, useState } from "react";
import {
  type Dashboard,
  type Source,
  dashboardEventsUrl,
  fetchDashboard,
} from "./dashboard";

const refreshMilliseconds = 30_000;

export function useDashboard(source: Source) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let queued = false;
    let streamReady = false;
    let interval: number | undefined;
    let events: EventSource | undefined;

    function startFallback() {
      if (interval === undefined && !controller.signal.aborted) {
        interval = window.setInterval(load, refreshMilliseconds);
      }
    }

    function stopFallback() {
      if (interval !== undefined) {
        window.clearInterval(interval);
        interval = undefined;
      }
    }

    async function load() {
      if (controller.signal.aborted) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      try {
        const result = await fetchDashboard(source, controller.signal);
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
          if (streamReady) stopFallback();
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          startFallback();
        }
      } finally {
        inFlight = false;
        if (queued) {
          queued = false;
          void load();
        }
      }
    }
    void load();
    startFallback();
    if (typeof EventSource === "function") {
      try {
        events = new EventSource(dashboardEventsUrl(source));
        events.onmessage = (event) => {
          if (event.data !== "refresh" || controller.signal.aborted) return;
          streamReady = true;
          void load();
        };
        events.onerror = () => {
          streamReady = false;
          startFallback();
        };
      } catch {
        // The periodic refresh continues in environments where SSE cannot start.
      }
    }
    return () => {
      controller.abort();
      events?.close();
      stopFallback();
    };
  }, [source]);
  return { data, error };
}
