import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SnowOutlook } from "../../app/weather-forecast";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastPeriod,
  snowOutlook,
  parseWeather,
} from "../../lib/weather";
import { unavailableWeather, weatherFixture } from "../weather-fixture";

const fixtureTime = Date.parse(weatherFixture.fetched_at!);

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(fixtureTime);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const response = (value: unknown) => new Response(JSON.stringify(value));

describe("weather contract", () => {
  test("validates actual, missing and zero values and continuous hourly forecasts", () => {
    expect(parseWeather(weatherFixture)).toEqual(weatherFixture);
    const { current, hours, later_hours, ...legacy } = weatherFixture;
    expect(parseWeather(legacy)).toEqual(legacy);
    expect(later_hours).toHaveLength(134);
    expect(
      formatForecastPeriod(
        Date.parse(hours![14].time) - 3_600_000,
        Date.parse(hours![14].time),
      ),
    ).toEqual({ date: "12/21", range: "23:00〜12/22 00:00" });
    expect(
      formatForecastPeriod(
        Date.parse(hours![15].time) - 3_600_000,
        Date.parse(hours![15].time),
      ),
    ).toEqual({ date: "12/22", range: "00:00〜01:00" });
    expect(current?.temperature_c).toBe(-2.5);
    expect(
      parseWeather({
        ...weatherFixture,
        status: "stale",
        days: weatherFixture.days.slice(1),
      }).status,
    ).toBe("stale");
    expect(parseWeather(unavailableWeather)).toEqual(unavailableWeather);
    expect(formatForecastDate("2026-12-21")).toContain("12/21");
  });

  test("rejects invalid conditions, dates, units and inconsistent forecast states", () => {
    const day = weatherFixture.days[0];
    const invalidDays = [
      null,
      { ...day, date: 1 },
      { ...day, date: "2026-1-01" },
      { ...day, date: "2026-13-01" },
      { ...day, date: "2026-02-30" },
      { ...day, weather_code: 100 },
      { ...day, weather_code: 1.2 },
      { ...day, temperature_min_c: -101 },
      { ...day, temperature_max_c: "3" },
      { ...day, temperature_max_c: -10 },
      { ...day, snowfall_cm: -0.1 },
      { ...day, snowfall_cm: undefined },
      { ...day, precipitation_probability_percent: 100.1 },
      { ...day, wind_gust_max_m_s: Infinity },
    ];
    const invalidForecasts = [
      null,
      [],
      { ...weatherFixture, status: "unknown" },
      { ...weatherFixture, status: ["fresh"] },
      { ...weatherFixture, location: null },
      { ...weatherFixture, location: "" },
      { ...weatherFixture, provider: "provider" },
      { ...weatherFixture, source_url: "javascript:alert(1)" },
      { ...weatherFixture, days: {} },
      { ...weatherFixture, days: [...weatherFixture.days, day] },
      { ...weatherFixture, days: [] },
      { ...weatherFixture, days: weatherFixture.days.slice(1) },
      { ...weatherFixture, days: [day, ...weatherFixture.days.slice(0, 6)] },
      {
        ...weatherFixture,
        status: "stale",
        days: [day, weatherFixture.days[2]],
      },
      { ...weatherFixture, fetched_at: null },
      { ...weatherFixture, fetched_at: "bad" },
      { ...unavailableWeather, days: [day] },
      { ...unavailableWeather, fetched_at: weatherFixture.fetched_at },
      {
        ...weatherFixture,
        current: { ...weatherFixture.current, wind_gust_m_s: -1 },
      },
      {
        ...weatherFixture,
        hours: [{ ...weatherFixture.hours![0], snowfall_cm: -1 }],
      },
      {
        ...weatherFixture,
        hours: [weatherFixture.hours![0], weatherFixture.hours![2]],
      },
      {
        ...weatherFixture,
        hours: [
          { ...weatherFixture.hours![0], time: "2026-12-21T10:30:00+09:00" },
        ],
      },
      { ...weatherFixture, later_hours: weatherFixture.later_hours!.slice(1) },
      {
        ...weatherFixture,
        later_hours: [{ ...weatherFixture.later_hours![0], snowfall_cm: -1 }],
      },
      { ...unavailableWeather, later_hours: weatherFixture.later_hours },
      ...invalidDays.map((invalid) => ({ ...weatherFixture, days: [invalid] })),
    ];
    for (const invalid of invalidForecasts) {
      expect(() => parseWeather(invalid)).toThrow("予報のデータ形式");
    }
  });

  test("uses the weather endpoint and rejects HTTP errors", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(weatherFixture))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", mock);
    const signal = new AbortController().signal;
    await expect(fetchWeather(signal)).resolves.toEqual(weatherFixture);
    expect(mock).toHaveBeenCalledWith(expect.any(URL), {
      signal,
      cache: "no-store",
    });
    expect(mock.mock.calls[0][0].pathname).toBe("/api/v1/weather");
    expect(mock.mock.calls[0][0].search).toBe("");
    await expect(fetchWeather(signal)).rejects.toThrow("503");
  });
});

describe("weather shelf", () => {
  test("shows snowfall totals, when it starts and weather-based removal windows", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(weatherFixture)));
    const { container } = render(<SnowOutlook />);
    expect(
      screen.getByText("降雪・除雪の見通しを読み込んでいます…"),
    ).toBeTruthy();
    expect(container.querySelector(".skeleton")).toBeTruthy();
    const daily = await screen.findByRole("list", {
      name: "日別の降雪と除雪候補",
    });
    const rows = within(daily).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    const bars = within(
      screen.getByRole("list", { name: "3時間ごとの予想降雪量" }),
    ).getAllByRole("listitem");
    expect(bars).toHaveLength(8);
    expect(bars[0].getAttribute("aria-label")).toContain("09:00〜12:00 3.6 cm");
    expect(screen.getByText("12/21 09:00〜12:00")).toBeTruthy();
    expect(screen.getByText("12/21 12:00〜15:00")).toBeTruthy();
    expect(screen.getByText(/瞬間風速 最大 3.6/)).toBeTruthy();
    expect(within(rows[0]).getByText("32.4 cm")).toBeTruthy();
    expect(within(rows[0]).getByText("候補あり")).toBeTruthy();
    expect(within(rows[1]).getByText("09〜15時")).toBeTruthy();
    expect(within(rows[2]).getByText("― cm")).toBeTruthy();
    expect(within(rows[2]).getByText("不明")).toBeTruthy();
    expect(within(rows[3]).getByText("11〜14時")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "週間気象予報" })).toBeNull();
    expect(container.querySelector(".skeleton")).toBeNull();
    expect(screen.getByText("新潟県長岡市周辺")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "降雪・除雪の見通しの出典" })
        .getAttribute("href"),
    ).toMatch(/^\/settings\/?#data-sources$/);
    expect(screen.getByText(/9:00 取得/)).toBeTruthy();
    expect(screen.getByText(/安全性を保証/)).toBeTruthy();
  });

  test("does not recommend periods with missing data, snow, rain, wind or old forecasts", () => {
    const dry = {
      ...weatherFixture.hours![3],
      weather_code: 3,
      snowfall_cm: 0,
      precipitation_probability_percent: 20,
      wind_gust_m_s: 4.9,
    };
    const hours = [
      dry,
      {
        ...weatherFixture.hours![4],
        ...{
          weather_code: 61,
          snowfall_cm: 0,
          precipitation_probability_percent: 10,
          wind_gust_m_s: 3,
        },
      },
      { ...weatherFixture.hours![5], snowfall_cm: null },
    ];
    const nearOnly = { ...weatherFixture, later_hours: [] };
    const result = snowOutlook({ ...nearOnly, hours }, fixtureTime);
    expect(result.windows).toHaveLength(1);
    expect(result.windows[0].end - result.windows[0].start).toBe(3_600_000);
    expect(result.total?.snowfall).toBeNull();
    expect(result.incomplete).toBe(true);
    expect(
      snowOutlook(
        { ...nearOnly, hours: [{ ...dry, wind_gust_m_s: 5 }] },
        fixtureTime,
      ).windows,
    ).toHaveLength(0);
    expect(
      snowOutlook(
        {
          ...nearOnly,
          hours: [{ ...dry, precipitation_probability_percent: 21 }],
        },
        fixtureTime,
      ).windows,
    ).toHaveLength(0);
    expect(
      snowOutlook({ ...weatherFixture, status: "stale" }, fixtureTime).windows,
    ).toHaveLength(0);
    expect(
      snowOutlook(
        { ...weatherFixture, status: "stale" },
        fixtureTime,
      ).days.every((day) => !day.candidate),
    ).toBe(true);
    expect(
      snowOutlook(weatherFixture, Date.parse("2026-12-21T12:30:00+09:00"))
        .windows[0].start,
    ).toBe(Date.parse("2026-12-21T13:00:00+09:00"));
    expect(snowOutlook(nearOnly, fixtureTime).days[1].status).toBe("日別候補");
  });

  test("automatically refreshes a fresh forecast after 30 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stale = { ...weatherFixture, status: "stale" };
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(weatherFixture))
      .mockResolvedValueOnce(response(stale));
    vi.stubGlobal("fetch", mock);
    render(<SnowOutlook />);
    await act(async () => {});
    expect(
      within(
        screen.getByRole("list", { name: "日別の降雪と除雪候補" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(7);
    await act(async () => vi.advanceTimersByTimeAsync(1_799_999));
    expect(mock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("前回取得した予報")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "除雪候補の時間帯" })).toBeNull();
  });

  test("retries unavailable results or network failures and recovers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(unavailableWeather))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response({ ...weatherFixture, status: "stale" }))
      .mockResolvedValueOnce(response(weatherFixture));
    vi.stubGlobal("fetch", mock);
    render(<SnowOutlook />);
    await act(async () => {});
    expect(
      screen.getByText(/降雪予測・除雪候補を取得できませんでした/),
    ).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(mock).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText(/降雪予測・除雪候補を取得できませんでした/),
    ).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("前回取得した予報")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "除雪候補の時間帯" })).toBeNull();
    expect(
      within(
        screen.getByRole("list", { name: "日別の降雪と除雪候補" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(7);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(mock).toHaveBeenCalledTimes(4);
    expect(screen.queryByText("前回取得した予報")).toBeNull();
  });

  test.each([true, false])(
    "cancels pending requests on unmount (%s)",
    async (success) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let resolve!: (value: Response) => void;
      let reject!: (error: Error) => void;
      const mock = vi.fn(
        () =>
          new Promise<Response>((ok, error) => {
            resolve = ok;
            reject = error;
          }),
      );
      vi.stubGlobal("fetch", mock);
      const { unmount } = render(<SnowOutlook />);
      const options = mock.mock.calls[0] as unknown as [URL, RequestInit];
      unmount();
      expect(options[1].signal?.aborted).toBe(true);
      await act(async () =>
        success
          ? resolve(response(weatherFixture))
          : reject(new Error("aborted")),
      );
      await act(async () => vi.advanceTimersByTimeAsync(30 * 60_000));
      expect(mock).toHaveBeenCalledTimes(1);
    },
  );
});
