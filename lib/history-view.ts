"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  apiOrigin,
  dashboardEventsUrl,
  sfuScale,
  deviceId,
  stateLabels,
  type SensorState,
  type Source,
} from "./dashboard";
import { recordServerTime } from "./freshness";
import type { HistoryRecord } from "./history";
import { subscribeRealtime } from "./realtime";

export type HistorySelection = {
  metric: string;
  start: string;
  end: string;
  state: SensorState | "all";
};

export type GraphPoint = {
  date: string;
  value: number | null;
  break_before?: boolean;
};
export type HistoryBucket = {
  start: number;
  count: number;
  valid: number;
  states: Partial<Record<SensorState, number>>;
  points: GraphPoint[];
};

export type HistoryView = {
  revision: string;
  step: number;
  anchor: string | null;
  latest_at: string | null;
  server_time: string;
  buckets: HistoryBucket[];
  records: HistoryRecord[];
  page: number;
};

type ViewResponse = {
  revision: string;
  server_time: string;
  unchanged?: true;
  reset?: boolean;
  step?: number;
  anchor?: string | null;
  latest_at?: string | null;
  buckets?: HistoryBucket[];
  records?: HistoryRecord[];
  record_dates?: string[];
  page?: number;
};

class UnsupportedHistoryView extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const isNullableDate = (value: unknown): value is string | null =>
  value === null || isDate(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isPoint = (value: unknown): value is GraphPoint =>
  isObject(value) &&
  isDate(value.date) &&
  (value.value === null ||
    (typeof value.value === "number" && Number.isFinite(value.value))) &&
  (value.break_before === undefined || typeof value.break_before === "boolean");
const isRecord = (value: unknown): value is HistoryRecord =>
  isObject(value) &&
  typeof value.state === "string" &&
  Object.hasOwn(stateLabels, value.state) &&
  (value.error === undefined || typeof value.error === "string") &&
  isPoint(value);
const isBucket = (value: unknown): value is HistoryBucket =>
  isObject(value) &&
  isCount(value.start) &&
  isCount(value.count) &&
  isCount(value.valid) &&
  value.valid <= value.count &&
  isObject(value.states) &&
  Object.entries(value.states).every(
    ([state, count]) => Object.hasOwn(stateLabels, state) && isCount(count),
  ) &&
  Object.values(value.states).reduce<number>(
    (sum, count) => sum + Number(count),
    0,
  ) === value.count &&
  Array.isArray(value.points) &&
  value.points.length <= 4 &&
  value.points.every(isPoint);

async function requestView(
  source: Source,
  selection: HistorySelection,
  signal: AbortSignal,
  params: Record<string, string> = {},
): Promise<ViewResponse> {
  const url = new URL("/api/v1/history/view", apiOrigin);
  url.search = new URLSearchParams({
    device_id: deviceId,
    source,
    metric: selection.metric,
    state: selection.state,
    ...(selection.start && { start: selection.start }),
    ...(selection.end && { end: selection.end }),
    ...params,
  }).toString();
  if (sfuScale) url.searchParams.set("cache", "1");
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    cache: "no-store",
  });
  if (response.status === 404) throw new UnsupportedHistoryView();
  if (!response.ok) throw new Error("履歴を取得できません。");
  const value: unknown = await response.json();
  if (
    !isObject(value) ||
    typeof value.revision !== "string" ||
    !/^\d+$/.test(value.revision) ||
    !isDate(value.server_time)
  ) {
    throw new Error("履歴データの形式が正しくありません。");
  }
  if (params.mode === "check" && !isNullableDate(value.latest_at))
    throw new Error("履歴データの形式が正しくありません。");
  if (params.mode !== "check" && value.unchanged !== true) {
    if (
      !Array.isArray(value.records) ||
      value.records.length > 25 ||
      !value.records.every(isRecord) ||
      !isCount(value.page) ||
      !isNullableDate(value.latest_at)
    ) {
      throw new Error("履歴データの形式が正しくありません。");
    }
    if (
      value.record_dates !== undefined &&
      (!Array.isArray(value.record_dates) ||
        value.record_dates.length > 25 ||
        !value.record_dates.every(isDate))
    ) {
      throw new Error("履歴データの形式が正しくありません。");
    }
    if (
      params.mode !== "page" &&
      (!isCount(value.step) ||
        value.step < 1 ||
        !isNullableDate(value.anchor) ||
        typeof value.reset !== "boolean" ||
        !Array.isArray(value.buckets) ||
        value.buckets.length > 256 ||
        !value.buckets.every(isBucket))
    ) {
      throw new Error("履歴データの形式が正しくありません。");
    }
  }
  recordServerTime(value.server_time);
  return value as ViewResponse;
}

export function applyHistoryView(
  previous: HistoryView | null,
  response: ViewResponse,
): HistoryView {
  if (response.unchanged && previous)
    return { ...previous, server_time: response.server_time };
  if (
    !response.buckets ||
    response.step === undefined ||
    response.anchor === undefined ||
    response.latest_at === undefined ||
    !response.records ||
    response.page === undefined ||
    (!response.reset && !previous)
  ) {
    throw new Error("履歴データの形式が正しくありません。");
  }
  const buckets = new Map(
    (response.reset ? [] : previous!.buckets).map((bucket) => [
      bucket.start,
      bucket,
    ]),
  );
  for (const bucket of response.buckets) {
    if (bucket.count) buckets.set(bucket.start, bucket);
    else buckets.delete(bucket.start);
  }
  let records = response.records;
  if (response.record_dates) {
    const known = new Map(
      [...(previous?.records ?? []), ...records].map((record) => [
        record.date,
        record,
      ]),
    );
    records = response.record_dates.map((date) => {
      const record = known.get(date);
      if (!record) throw new Error("履歴データの形式が正しくありません。");
      return record;
    });
  }
  return {
    revision: response.revision,
    server_time: response.server_time,
    step: response.step,
    anchor: response.anchor,
    latest_at: response.latest_at,
    records,
    page: response.page,
    buckets: [...buckets.values()].sort((a, b) => a.start - b.start),
  };
}

export function useHistoryView(source: Source, selection: HistorySelection) {
  const { metric, start, end, state } = selection;
  const query = useMemo(
    () => ({ source, metric, start, end, state }),
    [source, metric, start, end, state],
  );
  const [snapshot, setSnapshot] = useState<{
    query: typeof query;
    view: HistoryView;
  }>();
  const [failed, setFailed] = useState<typeof query>();
  const [loading, setLoading] = useState<typeof query>();
  const [pending, setPending] = useState<typeof query>();
  const [unsupported, setUnsupported] = useState(false);
  const operations = useRef<{
    refresh: () => void;
    page: (page: number) => void;
    reset: () => void;
  } | null>(null);

  useEffect(() => {
    if (unsupported || (query.start && query.end && query.start > query.end))
      return;
    let current: HistoryView | null = null;
    let frozen = false;
    let active: AbortController | null = null;
    let queued = false;
    let disposed = false;

    function show(view: HistoryView) {
      current = view;
      setSnapshot({ query, view });
      setFailed(undefined);
    }

    async function load(kind: "refresh" | "page" | "reset", page = 0) {
      if (disposed) return;
      if (active && kind === "refresh") {
        queued = true;
        return;
      }
      active?.abort();
      const controller = new AbortController();
      active = controller;
      if (kind !== "refresh" || !current) setLoading(query);
      try {
        if (kind === "page" && current) {
          const before = current;
          const result = await requestView(source, query, controller.signal, {
            mode: "page",
            page: String(page),
            snapshot: before.revision,
            ...(before.anchor ? { anchor: before.anchor } : {}),
          });
          if (controller.signal.aborted) return;
          if (!result.records || result.page === undefined)
            throw new Error("履歴を取得できません。");
          if (result.revision !== before.revision) {
            frozen = true;
            setPending(query);
          }
          show({ ...before, records: result.records, page: result.page });
        } else if (
          kind === "refresh" &&
          current &&
          (current.page !== 0 || frozen)
        ) {
          const result = await requestView(source, query, controller.signal, {
            mode: "check",
          });
          if (controller.signal.aborted) return;
          if (result.revision !== current.revision) {
            frozen = true;
            setPending(query);
          }
          show({
            ...current,
            server_time: result.server_time,
            latest_at: result.latest_at ?? null,
          });
        } else {
          const before = kind === "reset" ? null : current;
          const result = await requestView(
            source,
            query,
            controller.signal,
            before
              ? {
                  since: before.revision,
                  step: String(before.step),
                  known: before.records.map((record) => record.date).join(","),
                }
              : {},
          );
          if (controller.signal.aborted) return;
          show(applyHistoryView(before, result));
          frozen = false;
          setPending(undefined);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof UnsupportedHistoryView && !current)
          setUnsupported(true);
        else setFailed(query);
      } finally {
        if (active === controller) {
          active = null;
          if (!disposed) {
            setLoading(undefined);
            if (queued) {
              queued = false;
              void load("refresh");
            }
          }
        }
      }
    }
    operations.current = {
      refresh: () => void load("refresh"),
      page: (page) => void load("page", page),
      reset: () => void load("reset"),
    };
    void load("refresh");
    return () => {
      disposed = true;
      active?.abort();
      operations.current = null;
    };
  }, [source, query, unsupported]);

  useEffect(() => {
    if (unsupported) return;
    const controller = new AbortController();
    let events: EventSource | undefined;
    let timer: number;
    let realtime = false;
    let silence: number | undefined;
    let sseDelay: number | undefined;
    let liveTimer: number | undefined;
    let lastRefresh = 0;
    const refresh = () => operations.current?.refresh();
    function scheduleRefresh() {
      if (!sfuScale) {
        refresh();
        return;
      }
      if (liveTimer !== undefined) return;
      const delay = Math.max(0, lastRefresh + 15_000 - Date.now());
      liveTimer = window.setTimeout(
        () => {
          liveTimer = undefined;
          lastRefresh = Date.now();
          refresh();
        },
        delay + Math.random() * 5000,
      );
    }
    function poll(interval: number) {
      window.clearInterval(timer);
      timer = window.setInterval(
        refresh,
        interval + (sfuScale ? Math.random() * 15000 : 0),
      );
    }
    function startEvents() {
      if (events || typeof EventSource !== "function") return;
      try {
        events = new EventSource(dashboardEventsUrl(source));
        events.onmessage = (event) => {
          if (event.data !== "refresh" || controller.signal.aborted) return;
          scheduleRefresh();
          poll(60_000);
          window.clearTimeout(silence);
          silence = window.setTimeout(() => poll(30_000), 90_000);
        };
        events.onerror = () => {
          if (sfuScale) {
            events?.close();
            events = undefined;
          }
          poll(30_000);
        };
      } catch {
        /* Polling remains active. */
      }
    }
    function delayedEvents() {
      if (sfuScale && typeof RTCPeerConnection === "function") {
        window.clearTimeout(sseDelay);
        sseDelay = window.setTimeout(
          startEvents,
          10000 + Math.random() * 15000,
        );
      } else startEvents();
    }
    poll(30_000);
    delayedEvents();
    subscribeRealtime(
      source,
      controller.signal,
      () => {
        realtime = true;
        window.clearTimeout(sseDelay);
        events?.close();
        events = undefined;
        window.clearTimeout(silence);
        poll(60_000);
        scheduleRefresh();
      },
      () => {
        if (!realtime || controller.signal.aborted) return;
        realtime = false;
        delayedEvents();
        poll(30_000);
        scheduleRefresh();
      },
      (message) => {
        if (controller.signal.aborted) return;
        if (sfuScale && message !== "refresh") {
          try {
            if (JSON.parse(message)?.type === "heartbeat") return;
          } catch {
            return;
          }
        }
        scheduleRefresh();
      },
    );
    return () => {
      controller.abort();
      events?.close();
      window.clearInterval(timer);
      window.clearTimeout(silence);
      window.clearTimeout(sseDelay);
      window.clearTimeout(liveTimer);
    };
  }, [source, unsupported]);

  return {
    data: snapshot?.query === query ? snapshot.view : null,
    initialized: !!snapshot,
    error: failed === query,
    loading: loading === query,
    pending: pending === query,
    unsupported,
    onPageChange: (page: number) => operations.current?.page(page),
    resetPage: () => operations.current?.reset(),
  };
}
