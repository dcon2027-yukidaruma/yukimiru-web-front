import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { formatTime } from "../../lib/dashboard";
import { subscribeRealtime } from "../../lib/realtime";
import { storeRoofCalibration } from "../../lib/roof-calibration";
import { useDashboard } from "../../lib/use-dashboard";
import { fixture } from "../fixtures";

vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));
vi.mock("../../lib/realtime", () => ({ subscribeRealtime: vi.fn() }));

const latest = {
  ...fixture.latest!,
  observed_at: "2026-12-21T00:04:00.000001Z",
  readings: {
    ...fixture.latest!.readings,
    hc_sr04: { status: "ok", values: { distance_cm: 12 } },
  },
};
const update = {
  ...fixture,
  latest,
  history: [],
  server_time: "2026-12-21T00:04:01Z",
};
const offline = () => new Response(null, { status: 503 });
const request = vi.fn<typeof fetch>();
let receive: (message: string) => void;

beforeEach(() => {
  vi.setSystemTime(new Date(update.server_time));
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    request.mockReset().mockImplementation(async () => offline()),
  );
  vi.mocked(subscribeRealtime).mockImplementation(
    (_, _signal, _ready, _lost, onMessage) => {
      receive = onMessage;
    },
  );
  storeRoofCalibration(fixture.source, {
    source: fixture.source,
    deviceId: fixture.device_id,
    direction: "vertical_down",
    referenceDistanceCm: 42,
    calibratedAt: "2026-12-21T00:02:00.000Z",
  });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount() {
  sessionStorage.setItem("yukimiru-replay-mode", "1");
  render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
}

function push(value: unknown) {
  act(() => receive(JSON.stringify(value)));
}

function expectLive() {
  expect(screen.getByRole("alert").textContent).toContain(
    "計測データを同期できませんでした。",
  );
  expect(screen.getByRole("alert").textContent).toContain(
    "リアルタイムで受信した最新の計測値",
  );
  expect(screen.queryByText(/前回の計測値|更新なし|前回取得/)).toBeNull();
  expect(screen.getByText(formatTime(latest.observed_at))).toBeTruthy();
  expect(screen.getByText("30 cm")).toBeTruthy();
  expect(screen.getByLabelText("主要な最新計測値").textContent).toContain(
    "12cm",
  );
}

test("only a newer valid live measurement restores the current display while HTTP retries", async () => {
  request.mockResolvedValueOnce(Response.json(fixture));
  mount();
  await screen.findByText("40 cm");
  await act(async () => receive("refresh"));
  for (const invalid of [
    fixture,
    { ...update, latest: { ...latest, observed_at: "2026-12-21T00:02:00Z" } },
    { ...update, device_id: "roof-02" },
    { ...update, latest: { ...latest, source: "measured" } },
    { ...update, latest: { ...latest, observed_at: "bad" } },
    { ...update, latest: null },
    { ...update, latest: { ...latest, readings: null } },
  ]) {
    push(invalid);
    expect(screen.getByText("前回の計測値です。")).toBeTruthy();
    expect(screen.getByText("更新なし・要確認")).toBeTruthy();
    expect(screen.getByText("更新なし")).toBeTruthy();
    expect(
      screen.getByText(formatTime(fixture.latest!.observed_at)),
    ).toBeTruthy();
  }
  push(update);
  expectLive();
  push(fixture);
  await act(async () => receive("refresh"));
  expectLive();

  request.mockResolvedValueOnce(Response.json(update));
  await act(async () => receive("refresh"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("30 cm")).toBeTruthy();
});

test("a push during the first failed fetch survives a lagging HTTP snapshot", async () => {
  const pending = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(pending.promise);
  mount();
  push(update);
  await act(async () => pending.resolve(offline()));
  expectLive();
  request.mockResolvedValueOnce(Response.json(fixture));
  await act(async () => receive("refresh"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("30 cm")).toBeTruthy();
});

test("an initial outage cannot be recovered by stale, unusable or duplicate measurements", async () => {
  mount();
  await screen.findByRole("alert");
  const older = { ...latest, observed_at: "2026-12-21T00:04:00.000000Z" };
  push({
    ...update,
    latest: { ...older, observed_at: "2026-12-21T00:00:00Z" },
    stale: true,
  });
  expect(screen.getByText("更新なし・要確認")).toBeTruthy();
  push({
    ...update,
    latest: {
      ...older,
      readings: { hc_sr04: { status: "ok", values: { distance_cm: -1 } } },
    },
  });
  expect(screen.getByText("更新なし・要確認")).toBeTruthy();
  push(update);
  expectLive();
  push({ ...update, latest: older, server_time: "2026-12-21T00:14:00.001Z" });
  expect(screen.getByText("前回の計測値です。")).toBeTruthy();
  push(update);
  expect(screen.getByText("更新なし")).toBeTruthy();
});

test("a fresh push expires after ten minutes on the server clock even without HTTP", async () => {
  vi.useFakeTimers({ now: new Date(update.server_time) });
  await act(async () => mount());
  push(update);
  push({ ...fixture, server_time: "2026-12-21T00:13:59Z" });
  act(() => vi.advanceTimersByTime(1_000));
  expectLive();
  push(update);
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText("更新なし")).toBeTruthy();
  expect(screen.getByText("前回の計測値です。")).toBeTruthy();
  expect(screen.queryByText("30 cm")).toBeNull();
});

test("a single live sample cannot recover an unsynced history query", async () => {
  const { result } = renderHook(() =>
    useDashboard(fixture.source, { start: "", end: "" }),
  );
  await vi.waitFor(() => expect(result.current.error).toBe(true));
  push(update);
  expect(result.current).toMatchObject({ error: true, live: false });
});
