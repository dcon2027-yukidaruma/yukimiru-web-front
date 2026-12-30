import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SnowRemovalRecommendation } from "../../app/snow-removal-recommendation";
import { fetchSnowRemovalRecommendation } from "../../lib/snow-removal-recommendation";
import {
  candidateRecommendation,
  measuredUnavailableRecommendation,
  weatherReferenceRecommendation,
} from "../snow-removal-fixture";

const heading = "除雪日時の提案（DL試作）";
const thresholdLabel = "受け板の積雪質量の目安（kg）";
const queryError = "除雪日時の提案を取得できませんでした。";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("shows the synthetic candidate and recomputes to weather-only reference", async () => {
  const fetch = vi.fn(async (url: URL) =>
    Response.json(
      url.searchParams.get("threshold_kg") === "1.35"
        ? candidateRecommendation
        : weatherReferenceRecommendation,
    ),
  );
  vi.stubGlobal("fetch", fetch);
  render(<SnowRemovalRecommendation source="simulation" demo />);
  expect(screen.getByText(/読み込んでいます/)).toBeTruthy();
  expect(await screen.findByText("除雪の候補日時")).toBeTruthy();
  const view = within(screen.getByRole("region", { name: heading }));
  expect(view.getByText("実雪での精度は未検証")).toBeTruthy();
  expect(
    within(view.getByRole("status")).getByText("11/30 08:00〜12:00"),
  ).toBeTruthy();
  const slots = within(view.getByRole("list", { name: "時間帯ごとの推奨度" }));
  expect(slots.getByText("0.52")).toBeTruthy();
  expect(slots.getByText("枠の終了までに目安到達の見込み")).toBeTruthy();
  expect(view.getByText("0.823 kg")).toBeTruthy();

  fireEvent.change(view.getByLabelText(thresholdLabel), {
    target: { value: "4.0" },
  });
  fireEvent.click(view.getByRole("button", { name: "目安を適用" }));
  expect(await view.findByText(/72時間以内に目安へ達しない/)).toBeTruthy();
  expect(view.getByText(/天候の参考枠/)).toBeTruthy();
  expect(view.queryByText("除雪の候補日時")).toBeNull();
  expect(
    fetch.mock.calls.map(([url]) => url.searchParams.get("threshold_kg")),
  ).toEqual(["1.35", "4"]);
  expect(fetch.mock.calls[0][0].pathname).toBe(
    "/api/v1/snow-removal/recommendation",
  );
  expect(fetch.mock.calls[0][0].searchParams.get("device_id")).toBe("roof-01");
});

test("shows measured input and withholding reason without an editable threshold", async () => {
  const fetch = vi.fn(async (_url: URL) =>
    Response.json(measuredUnavailableRecommendation),
  );
  vi.stubGlobal("fetch", fetch);
  render(<SnowRemovalRecommendation source="measured" demo={false} />);
  expect(await screen.findByText(/ロードセルが未校正/)).toBeTruthy();
  expect(screen.getByText("未取得")).toBeTruthy();
  expect(screen.queryByText("69.8 %RH")).toBeNull();
  expect(screen.queryByText("-4.5 ℃")).toBeNull();
  expect(screen.getByText("屋外用プローブ温度")).toBeTruthy();
  expect(screen.getByText("-3.2 ℃")).toBeTruthy();
  expect(screen.queryByText("除雪の候補日時")).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(fetch.mock.calls[0][0].searchParams.get("source")).toBe("measured");
});

test("keeps replay data separate from the synthetic recommendation", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<SnowRemovalRecommendation source="simulation" demo={false} />);
  expect(
    screen.getByText("再生データでは除雪日時の提案を利用できません。"),
  ).toBeTruthy();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test("clears the synthetic result and threshold while measured inputs are loading", async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetch = vi.fn(async (url: URL) => {
    const source = url.searchParams.get("source");
    if (source === "measured") return promise;
    return Response.json(
      url.searchParams.get("threshold_kg") === "4"
        ? weatherReferenceRecommendation
        : candidateRecommendation,
    );
  });
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(
    <SnowRemovalRecommendation source="simulation" demo />,
  );
  expect(await screen.findByText("除雪の候補日時")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(thresholdLabel), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "目安を適用" }));
  expect(await screen.findByText(/天候の参考枠/)).toBeTruthy();
  rerender(<SnowRemovalRecommendation source="measured" demo={false} />);

  expect(screen.getByText(/読み込んでいます/)).toBeTruthy();
  expect(screen.queryByText(/天候の参考枠|0.823 kg|4.00 kg/)).toBeNull();
  expect(fetch.mock.calls.at(-1)![0].searchParams.get("threshold_kg")).toBe(
    "1.35",
  );
  await act(async () =>
    resolve(Response.json(measuredUnavailableRecommendation)),
  );
  expect(await screen.findByText(/ロードセルが未校正/)).toBeTruthy();
});

test.each([
  ["already_reached", /すでに目安/],
  ["no_slot", /完了できる候補枠がありません/],
  ["unavailable", /必要な入力を確認できない/],
])("shows the %s decision without a candidate", async (status, message) => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      ...candidateRecommendation,
      status,
      candidate: null,
      slots: [],
      latest: null,
    }),
  );
  render(<SnowRemovalRecommendation source="simulation" demo />);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByText("除雪の候補日時")).toBeNull();
});

test("retries an unavailable request at the previously applied threshold", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(candidateRecommendation));
  vi.stubGlobal("fetch", fetch);
  render(<SnowRemovalRecommendation source="simulation" demo />);
  expect(await screen.findByText(queryError)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  expect(await screen.findByText("除雪の候補日時")).toBeTruthy();
  expect(fetch.mock.calls[1][0].toString()).toBe(
    fetch.mock.calls[0][0].toString(),
  );
});

test("discards an older response when the user applies a new threshold", async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(promise)
    .mockResolvedValueOnce(Response.json(weatherReferenceRecommendation));
  vi.stubGlobal("fetch", fetch);
  render(<SnowRemovalRecommendation source="simulation" demo />);
  fireEvent.change(screen.getByLabelText(thresholdLabel), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "目安を適用" }));
  expect(await screen.findByText(/天候の参考枠/)).toBeTruthy();
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => resolve(Response.json(candidateRecommendation)));
  expect(screen.queryByText("除雪の候補日時")).toBeNull();
});

test.each([
  null,
  { source: "measured" },
  { model_source: "measured" },
  { uncertainty: "verified" },
  { status: "unknown" },
  { reason: 1 },
  { candidate: null },
  { candidate: { ...candidateRecommendation.candidate, before_limit: false } },
  { candidate: { ...candidateRecommendation.candidate, score: 1.1 } },
  { weather_reference: candidateRecommendation.candidate },
  { slots: [{}] },
  { latest: { observed_at: "today" } },
])("rejects an incompatible recommendation response (%j)", async (patch) => {
  const fetch = vi.fn(async () =>
    Response.json(patch ? { ...candidateRecommendation, ...patch } : null),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(
    fetchSnowRemovalRecommendation(
      "simulation",
      1.35,
      new AbortController().signal,
    ),
  ).rejects.toThrow("除雪日時の提案データを確認できません。");
});

test("rejects a synthetic candidate delivered to measured mode", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ ...candidateRecommendation, source: "measured" }),
  );
  render(<SnowRemovalRecommendation source="measured" demo={false} />);
  expect(await screen.findByText(queryError)).toBeTruthy();
  expect(screen.queryByText("除雪の候補日時")).toBeNull();
});

const initialTime = "2026-12-30T01:00:00.000001Z";
const nextTime = "2026-12-30T01:00:00.000002Z";
function measuredPanel(observedAt?: string) {
  return (
    <SnowRemovalRecommendation
      source="measured"
      demo={false}
      observedAt={observedAt}
    />
  );
}

function measuredResponse(observed_at: string, probe_temperature_c: number) {
  return Response.json({
    ...measuredUnavailableRecommendation,
    latest: {
      ...measuredUnavailableRecommendation.latest,
      observed_at,
      probe_temperature_c,
    },
  });
}

test("loads the first measurement after an empty result and ignores duplicate observations", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({ ...measuredUnavailableRecommendation, latest: null }),
    )
    .mockResolvedValueOnce(measuredResponse(initialTime, -0.1))
    .mockResolvedValueOnce(measuredResponse(nextTime, 2.3));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(measuredPanel());
  await screen.findByText(/ロードセルが未校正/);
  expect(screen.queryByText("最新の入力値")).toBeNull();
  rerender(measuredPanel(initialTime));
  await screen.findByText("-0.1 ℃");
  rerender(measuredPanel(initialTime));
  expect(fetch).toHaveBeenCalledTimes(2);
  rerender(measuredPanel(nextTime));
  expect(screen.queryByText("-0.1 ℃")).toBeNull();
  await screen.findByText("2.3 ℃");
  expect(
    screen
      .getByText("最新の入力値")
      .nextElementSibling?.getAttribute("datetime"),
  ).toBe(nextTime);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("discards delayed measured responses after a newer observation and a tab switch", async () => {
  const first = Promise.withResolvers<Response>();
  const third = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(measuredResponse(nextTime, 2.3))
    .mockReturnValueOnce(third.promise)
    .mockResolvedValueOnce(Response.json(candidateRecommendation));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(measuredPanel(initialTime));
  rerender(measuredPanel(nextTime));
  await screen.findByText("2.3 ℃");
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => first.resolve(measuredResponse(initialTime, -0.1)));
  expect(screen.getByText("2.3 ℃")).toBeTruthy();
  rerender(measuredPanel("2026-12-30T01:01:00Z"));
  rerender(<SnowRemovalRecommendation source="simulation" demo />);
  await screen.findByText("除雪の候補日時");
  expect(fetch.mock.calls[2][1]?.signal?.aborted).toBe(true);
  await act(async () =>
    third.resolve(measuredResponse("2026-12-30T01:01:00Z", 1.6)),
  );
  expect(screen.queryByText("1.6 ℃")).toBeNull();
  expect(screen.getByText("除雪の候補日時")).toBeTruthy();
});

test("never presents a lagging stored sample as current and permits a manual retry after HTTP failure", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(measuredResponse(initialTime, -0.1))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(measuredResponse(nextTime, 2.3));
  vi.stubGlobal("fetch", fetch);
  render(measuredPanel(nextTime));
  await screen.findByText(/最新の計測が提案に反映されていません/);
  expect(screen.queryByText("-0.1 ℃")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  await screen.findByText(queryError);
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  await screen.findByText("2.3 ℃");
  expect(fetch).toHaveBeenCalledTimes(3);
});
