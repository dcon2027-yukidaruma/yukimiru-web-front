"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Dashboard,
  type Source,
  dashboardEventsUrl,
  sharedLive,
  deviceId,
  fetchDashboard,
  fetchHistoryDashboard,
  hasNewerReading,
  mergeLiveReading,
  parseDashboard,
  sensors,
  sensorState,
} from "./dashboard";
import { liveReadingLifetime } from "./freshness";
import { subscribeRealtime } from "./realtime";
import { formatHistoryDate } from "./history";

const refreshMilliseconds = 30_000;

function hasMeasurement(data: Dashboard) {
  return sensors.some(({ id }) => {
    const state = sensorState(data, id);
    return state === "ok" || state === "uncalibrated";
  });
}

export function useDashboard(
  source: Source,
  period?: { start: string; end: string },
  enabled = true,
) {
  const directHistory = !!period;
  const start = directHistory ? period.start : "";
  const end = directHistory ? period.end : "";
  const [liveSource, setLiveSource] = useState<Source>();
  // A → B → A must start a new load even if B hasn't returned yet.
  const selection = useMemo(
    () => ({ source, directHistory, start, end }),
    [source, directHistory, start, end],
  );
  const [snapshot, setSnapshot] = useState<{
    selection: typeof selection;
    data: Dashboard;
  }>();
  const [failed, setFailed] = useState<typeof selection>();
  const query = useRef<{
    load: () => void;
    receive: (update: Dashboard) => void;
  } | null>(null);
  const fallback = useRef<{
    onSuccess: () => void;
    onError: () => void;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const { source, directHistory, start, end } = selection;
    if (start && end && start > end) return;
    const controller = new AbortController();
    let initialTimer: number | undefined;
    let inFlight = false;
    let queued = false;
    let current: Dashboard | null = null;
    let previous: Dashboard | undefined;
    let liveUpdates: Dashboard[] = [];
    let liveExpiry: { deadline: number; timer: number } | undefined;

    function clearLive() {
      window.clearTimeout(liveExpiry?.timer);
      liveExpiry = undefined;
      setLiveSource(undefined);
    }

    function trackLive(data: Dashboard, advances: boolean) {
      if (!advances && liveExpiry === undefined) return;
      if (!data.latest || data.stale || !hasMeasurement(data))
        return clearLive();
      const lifetime = liveReadingLifetime(data.latest, data.server_time);
      if (!lifetime) return clearLive();
      // A retry can advance server time, but cannot extend the same reading.
      const deadline = performance.now() + lifetime;
      if (!advances && liveExpiry && deadline >= liveExpiry.deadline) return;
      window.clearTimeout(liveExpiry?.timer);
      liveExpiry = { deadline, timer: window.setTimeout(clearLive, lifetime) };
      setLiveSource(source);
    }

    function applyReading(dashboard: Dashboard | null, update: Dashboard) {
      const merged = mergeLiveReading(dashboard, update, directHistory);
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

    function show(result: Dashboard) {
      if (controller.signal.aborted) return;
      // A snapshot may still lag a reading received before this request.
      if (
        liveExpiry !== undefined &&
        current &&
        hasNewerReading(current, result)
      ) {
        liveUpdates.push(current);
      } else {
        clearLive();
      }
      current = liveUpdates.reduce(applyReading, result);
      trackLive(current, false);
      setSnapshot({ selection, data: current });
      setFailed(undefined);
    }

    async function load() {
      window.clearTimeout(initialTimer);
      if (controller.signal.aborted) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      liveUpdates = [];
      try {
        const result = directHistory
          ? await fetchHistoryDashboard(source, controller.signal, start, end, {
              previous,
              onFirstPage: show,
            })
          : await fetchDashboard(source, controller.signal);
        if (!controller.signal.aborted) {
          previous = result;
          show(result);
          fallback.current?.onSuccess();
        }
      } catch {
        if (!controller.signal.aborted) {
          setFailed(selection);
          fallback.current?.onError();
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
    query.current = {
      load,
      receive(update) {
        if (inFlight) liveUpdates.push(update);
        if (directHistory && !current) return;
        const advances = !directHistory && hasNewerReading(update, current);
        current = applyReading(current, update);
        trackLive(current, advances);
        setSnapshot({ selection, data: current });
      },
    };
    if (sharedLive)
      initialTimer = window.setTimeout(load, Math.random() * 1500);
    else void load();
    return () => {
      window.clearTimeout(initialTimer);
      controller.abort();
      window.clearTimeout(liveExpiry?.timer);
      query.current = null;
    };
  }, [selection, enabled]);

  // The transport survives period changes and always targets the active query.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    // The server sends a refresh every minute. Allow 30 seconds for delivery.
    const eventSilenceTimeout = 90_000;
    let streamReady = false;
    let realtimeReady = false;
    let interval: number | undefined;
    let reconcile: number | undefined;
    let silenceTimer: number | undefined;
    let events: EventSource | undefined;

    function load() {
      query.current?.load();
    }

    function startFallback() {
      if (interval === undefined && !controller.signal.aborted) {
        interval = window.setInterval(
          load,
          refreshMilliseconds + (sharedLive ? Math.random() * 10_000 : 0),
        );
      }
    }

    function stopFallback() {
      if (interval !== undefined) {
        window.clearInterval(interval);
        interval = undefined;
      }
    }

    function onSilence() {
      streamReady = false;
      // A failed HTTP request may have already restarted polling.
      if (interval === undefined) {
        startFallback();
        load();
      }
    }

    function closeEvents() {
      window.clearTimeout(silenceTimer);
      events?.close();
      events = undefined;
    }

    fallback.current = {
      onSuccess() {
        if (streamReady) stopFallback();
      },
      onError: startFallback,
    };
    startFallback();
    function startEvents() {
      if (
        sharedLive ||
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
          window.clearTimeout(silenceTimer);
          silenceTimer = window.setTimeout(onSilence, eventSilenceTimeout);
          load();
        };
        stream.onerror = () => {
          if (controller.signal.aborted || events !== stream) return;
          window.clearTimeout(silenceTimer);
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
        if (controller.signal.aborted) return;
        realtimeReady = true;
        streamReady = true;
        closeEvents();
        stopFallback();
        // Reconcile records missed during setup or transport interruptions,
        // and refresh age-dependent fields even when no new readings arrive.
        load();
        reconcile = window.setInterval(
          load,
          60_000 + (sharedLive ? Math.random() * 10_000 : 0),
        );
      },
      () => {
        if (controller.signal.aborted || !realtimeReady) return;
        realtimeReady = false;
        streamReady = false;
        window.clearInterval(reconcile);
        startEvents();
        startFallback();
        load();
      },
      (message) => {
        if (controller.signal.aborted) return;
        if (message === "refresh") {
          load();
          return;
        }
        try {
          const update = parseDashboard(JSON.parse(message), deviceId, source);
          if (!update.latest) return;
          query.current?.receive(update);
        } catch {
          // Ignore malformed messages or other devices' public readings.
        }
      },
    );
    return () => {
      controller.abort();
      fallback.current = null;
      closeEvents();
      stopFallback();
      window.clearInterval(reconcile);
    };
  }, [source, enabled]);
  return {
    data: snapshot?.selection === selection ? snapshot.data : null,
    error: failed === selection,
    live: !directHistory && liveSource === source,
  };
}
