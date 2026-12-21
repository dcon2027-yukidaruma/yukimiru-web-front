"use client";

import { useEffect, useState } from "react";
import {
  type Dashboard,
  type Source,
  dashboardEventsUrl,
  deviceId,
  fetchDashboard,
  fetchHistoryDashboard,
  mergeLiveReading,
  parseDashboard,
} from "./dashboard";
import { subscribeRealtime } from "./realtime";
import { formatHistoryDate } from "./history";

const refreshMilliseconds = 30_000;

export function useDashboard(
  source: Source,
  period?: { start: string; end: string },
) {
  const directHistory = !!period;
  const start = directHistory ? period.start : "";
  const end = directHistory ? period.end : "";
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let queued = false;
    let streamReady = false;
    let realtimeReady = false;
    let interval: number | undefined;
    let reconcile: number | undefined;
    let events: EventSource | undefined;
    let current: Dashboard | null = null;
    let liveUpdates: Dashboard[] = [];

    function applyReading(dashboard: Dashboard | null, update: Dashboard) {
      const merged = mergeLiveReading(dashboard, update);
      if (!directHistory || !update.latest) return merged;
      const date = formatHistoryDate(update.latest.observed_at);
      if ((start && date < start) || (end && date > end)) {
        return {
          ...merged,
          history: dashboard?.history ?? [],
          history_limited: dashboard?.history_limited,
        };
      }
      return merged;
    }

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
      liveUpdates = [];
      try {
        const result = directHistory
          ? await fetchHistoryDashboard(source, controller.signal, start, end)
          : await fetchDashboard(source, controller.signal);
        if (!controller.signal.aborted) {
          current = liveUpdates.reduce(applyReading, result);
          setData(current);
          setError(false);
          if (streamReady) stopFallback();
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          startFallback();
        }
      } finally {
        liveUpdates = [];
        inFlight = false;
        if (queued) {
          queued = false;
          void load();
        }
      }
    }
    void load();
    startFallback();
    function startEvents() {
      if (
        events ||
        typeof EventSource !== "function" ||
        controller.signal.aborted
      )
        return;
      try {
        const stream = new EventSource(dashboardEventsUrl(source));
        events = stream;
        stream.onmessage = (event) => {
          if (
            event.data !== "refresh" ||
            controller.signal.aborted ||
            events !== stream
          )
            return;
          streamReady = true;
          void load();
        };
        stream.onerror = () => {
          if (controller.signal.aborted || events !== stream) return;
          streamReady = false;
          startFallback();
        };
      } catch {
        // The periodic refresh continues in environments where SSE cannot start.
      }
    }
    startEvents();
    subscribeRealtime(
      source,
      controller.signal,
      () => {
        realtimeReady = true;
        streamReady = true;
        events?.close();
        events = undefined;
        stopFallback();
        // Reconcile records missed during setup or transport interruptions,
        // and refresh age-dependent fields even when no new readings arrive.
        void load();
        reconcile = window.setInterval(load, 60_000);
      },
      () => {
        if (!realtimeReady) return;
        realtimeReady = false;
        streamReady = false;
        window.clearInterval(reconcile);
        startEvents();
        startFallback();
        void load();
      },
      (message) => {
        if (controller.signal.aborted) return;
        if (message === "refresh") {
          void load();
          return;
        }
        try {
          const update = parseDashboard(JSON.parse(message), deviceId, source);
          if (!update.latest) return;
          if (inFlight) liveUpdates.push(update);
          current = applyReading(current, update);
          setData(current);
        } catch {
          // Ignore malformed messages or other devices' public readings.
        }
      },
    );
    return () => {
      controller.abort();
      events?.close();
      stopFallback();
      window.clearInterval(reconcile);
    };
  }, [source, directHistory, start, end]);
  return { data, error };
}
