import {
  act,
  cleanup,
  render,
  screen,
  within,
  fireEvent,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { subscribeRealtime } from "../../lib/realtime";
import { formatTime } from "../../lib/dashboard";
import { measuredLoadDashboard } from "../load-cell-fixture";
import {
  candidateRecommendation,
  measuredUnavailableRecommendation,
} from "../snow-removal-fixture";
vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));
vi.mock("../../lib/realtime", () => ({ subscribeRealtime: vi.fn() }));
const t = (s: number) =>
  new Date(Date.parse("2026-12-30T01:00:00Z") + s * 1000).toISOString();
function data(at: number, gap = false, age = 1) {
  const d = measuredLoadDashboard(t(at), 11000 + at, 22000 + at);
  const readings = d.latest!.readings;
  delete readings.hc_sr04;
  delete readings.uart;
  delete d.sensor_states.hc_sr04;
  delete d.sensor_states.uart;
  if (gap) {
    readings.ds18b20 = { status: "disconnected" };
    d.sensor_states.ds18b20 = "not_connected";
  }
  d.server_time = t(at + age);
  d.candidates = [];
  return d;
}
let receive: (s: string) => void;
let current = data(0);
const request = vi.fn(async (input: URL | string) => {
  const u = new URL(input);
  if (u.pathname === "/api/v1/dashboard") return Response.json(current);
  if (u.pathname === "/api/v1/snow-removal/recommendation") {
    if (u.searchParams.get("source") === "simulation")
      return Response.json(candidateRecommendation);
    return Response.json({
      ...measuredUnavailableRecommendation,
      as_of: current.server_time,
      latest: {
        ...measuredUnavailableRecommendation.latest,
        observed_at: current.latest!.observed_at,
        distance_cm: null,
        snow_mass_kg: null,
        probe_temperature_c:
          current.sensor_states.ds18b20 === "ok" ? -1.3 : null,
        air_temperature_c: -2.3,
        humidity_percent: 81.3,
      },
    });
  }
  return new Response(null, { status: 503 });
});
beforeEach(() => {
  current = data(0);
  vi.setSystemTime(new Date(t(1)));
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("fetch", request.mockClear());
  vi.mocked(subscribeRealtime).mockImplementation(
    (_, _signal, _ready, _lost, onMessage) => {
      receive = onMessage;
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
});
const mount = () =>
  render(
    <MeasurementSourceProvider>
      <DashboardPage />
    </MeasurementSourceProvider>,
  );
const update = async (d: ReturnType<typeof data>) => {
  current = d;
  await act(async () => receive(JSON.stringify(d)));
};
const card = (name: string) =>
  screen.getByRole("heading", { name }).closest("article")!.textContent;
const check = (a: number) => {
  expect(screen.getByText(formatTime(t(a)))).toBeTruthy();
  expect(card("Pi筐体内の温湿度")).toContain("81.3");
  expect(card("曲げ・反射センサー")).toContain("1.634");
  for (const [cell, n] of [
    [10, 11000],
    [5, 22000],
  ]) {
    const contents = card("ロードセル（" + cell + "kg用）");
    expect(contents).toContain("未校正");
    expect(contents).toContain((n + a).toLocaleString("ja-JP"));
    expect(contents).toContain("counts");
  }
  expect(card("水中超音波距離")).toContain("欠測");
  expect(card("超音波距離")).toContain("欠測");
  const reco = within(
    screen.getByRole("region", { name: "除雪日時の提案（DL試作）" }),
  );
  expect(reco.getByText(/ロードセルが未校正/)).toBeTruthy();
  for (const label of ["積雪の質量", "距離"]) {
    expect(reco.getByText(label).nextElementSibling?.textContent).toBe(
      "未取得",
    );
  }
  expect(reco.queryByText("除雪の候補日時")).toBeNull();
};
test("5 channels, no camera, no ultrasonic: probe lost and recovered while all four channels continue", async () => {
  mount();
  await screen.findByText(/ロードセルが未校正/);
  check(0);
  const shelf = screen.getByLabelText("主要な最新計測値");
  const temperatures = () =>
    Array.from(shelf.querySelectorAll("dd"), (el) => el.textContent);
  expect(
    Array.from(shelf.querySelectorAll("dt"), (el) => el.textContent),
  ).toEqual(["防水温度", "筐体内温度", "筐体内湿度"]);
  expect(temperatures()).toEqual(["-1.3℃", "-2.3℃", "81.3%"]);
  expect(card("防水温度（屋外用）")).toContain("-1.3");
  await update(data(80, true));
  expect(temperatures()).toEqual(["―℃", "-2.3℃", "81.3%"]);
  check(80);
  expect(card("防水温度（屋外用）")).toContain("未接続");
  expect(card("防水温度（屋外用）")).not.toContain("-1.3");
  await update(data(160));
  check(160);
  expect(temperatures()[0]).toBe("-1.3℃");
  expect(card("防水温度（屋外用）")).toContain("-1.3");
});
test("stale measured data over ten minutes and recovery", async () => {
  current = data(0, false, 601);
  mount();
  await screen.findByText(/ロードセルが未校正/);
  expect(screen.getByText("前回の計測値です。")).toBeTruthy();
  await update(data(680));
  check(680);
  expect(screen.queryByText("前回の計測値です。")).toBeNull();
});
test("switch from sample candidate to measured, stale candidate clears", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "development");
  mount();
  await screen.findByText("除雪の候補日時");
  fireEvent.click(screen.getByText("実測"));
  await screen.findByText(/ロードセルが未校正/);
  check(0);
  expect(screen.queryByText("除雪の候補日時")).toBeNull();
});
test("recommendation latest inputs follow resumed measurement time (front #88)", async () => {
  mount();
  await screen.findByText(/ロードセルが未校正/);
  await update(data(680));
  check(680);
  const times = screen
    .getByRole("region", { name: "除雪日時の提案（DL試作）" })
    .querySelectorAll("time");
  expect(Array.from(times).map((el) => el.dateTime)).toContain(t(680));
});
test("development camera API 503 does not remove Pi readings", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_EK_RA8P1_URL", "http://127.0.0.1:8781");
  mount();
  await screen.findByText(/ロードセルが未校正/);
  expect(screen.getByText(/カメラ映像を取得できません/)).toBeTruthy();
  check(0);
  await update(data(80, true));
  check(80);
  await update(data(160));
  check(160);
});
test("live display ages with no later sample, resumes without old current readings", async () => {
  vi.useFakeTimers({ now: new Date(t(1)) });
  await act(async () => {
    mount();
  });
  check(0);
  await act(async () => {
    current = data(0, false, 600);
    await vi.advanceTimersByTimeAsync(570_000);
  });
  expect(screen.queryByText("前回の計測値です。")).toBeNull();
  await act(async () => {
    current = data(0, false, 601);
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(screen.getByText("前回の計測値です。")).toBeTruthy();
  await update(data(680));
  check(680);
  expect(screen.queryByText("前回の計測値です。")).toBeNull();
});

test("recommendation clears the missing probe and then restores it", async () => {
  mount();
  await screen.findByText(/ロードセルが未校正/);
  const probe = () =>
    screen.getByText("屋外用プローブ温度").nextElementSibling?.textContent;
  expect(probe()).toBe("-1.3 ℃");
  await update(data(80, true));
  expect(probe()).toBe("未取得");
  await update(data(160));
  expect(probe()).toBe("-1.3 ℃");
  const requests = () =>
    request.mock.calls.filter(([url]) =>
      new URL(url).pathname.endsWith("/recommendation"),
    );
  expect(requests()).toHaveLength(3);
  await update(data(160, false, 41));
  await act(async () => receive("refresh"));
  expect(requests()).toHaveLength(3);
});
