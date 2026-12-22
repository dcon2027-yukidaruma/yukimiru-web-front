import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SnowOutlook } from "../../app/weather-forecast";
import { createDemoWeather } from "../../lib/demo-weather";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastPeriod,
  snowOutlook,
  parseWeather,
  type OutlookRange,
} from "../../lib/weather";
import {
  delayedSnowWeather,
  unavailableWeather,
  weatherFixture,
} from "../weather-fixture";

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

function TestOutlook() {
  const [range, setRange] = useState<OutlookRange>("24h");
  return <SnowOutlook range={range} onRangeChange={setRange} />;
}

describe("sample weather", () => {
  test("shows a future daytime removal window in both ranges at every hour of the day", () => {
    for (let hour = 0; hour < 24; hour++) {
      for (const minute of [0, 59]) {
        const now = Date.UTC(2026, 11, 31, hour, minute);
        const forecast = createDemoWeather(now);
        expect(forecast.days).toHaveLength(7);
        expect(forecast.hours).toHaveLength(24);
        for (const range of ["24h", "7d"] as const) {
          const outlook = snowOutlook(forecast, now, range);
          expect(outlook.nextSnow?.snowfall).toBeCloseTo(3.6);
          const candidate = outlook.windows[0];
          expect(candidate.start).toBeGreaterThanOrEqual(outlook.nextSnow!.end);
          expect(candidate.start).toBeGreaterThanOrEqual(now);
          expect(candidate.end).toBeGreaterThan(candidate.start);
          expect(
            new Date(candidate.start + 9 * 3_600_000).getUTCHours(),
          ).toBeGreaterThanOrEqual(9);
          expect(
            new Date(candidate.end + 9 * 3_600_000).getUTCHours(),
          ).toBeLessThanOrEqual(15);
        }
      }
    }
  });

  test("uses the sample clock and skips the public forecast request until live weather is selected", async () => {
    const fetch = vi.fn(async () => response(weatherFixture));
    vi.stubGlobal("fetch", fetch);
    const onRangeChange = vi.fn();
    const sampleAt = weatherFixture.fetched_at;
    const { rerender } = render(
      <SnowOutlook
        range="24h"
        onRangeChange={onRangeChange}
        sampleAt={sampleAt}
      />,
    );
    expect(
      screen.getByText("12/21 12:00〜15:00", { exact: true }),
    ).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    rerender(
      <SnowOutlook
        range="7d"
        onRangeChange={onRangeChange}
        sampleAt={sampleAt}
      />,
    );
    expect(screen.getAllByText("候補あり").length).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
    rerender(<SnowOutlook range="24h" onRangeChange={onRangeChange} />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  });
});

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
  test("switches between 24 hours and seven days without exposing both charts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(weatherFixture)));
    const { container } = render(<TestOutlook />);
    expect(
      screen.getByText("降雪・除雪の見通しを読み込んでいます…"),
    ).toBeTruthy();
    expect(container.querySelector(".skeleton")).toBeTruthy();
    const chart = await screen.findByRole("list", {
      name: "3時間ごとの予想降雪量",
    });
    const bars = within(chart).getAllByRole("listitem");
    expect(bars).toHaveLength(8);
    expect(bars[0].getAttribute("aria-label")).toContain("09:00〜12:00 3.6 cm");
    expect(screen.getByText("12/21 09:00〜12:00")).toBeTruthy();
    expect(screen.getByText("12/21 12:00〜15:00")).toBeTruthy();
    expect(screen.queryByText("12/21 09:00〜12/22 09:00")).toBeNull();
    expect(
      screen
        .getByRole("radio", { name: "24時間" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.queryByRole("list", { name: "日別の降雪と除雪候補" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "7日間" }));
    const days = screen.getByRole("list", { name: "日別の降雪と除雪候補" });
    const rows = within(days).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    expect(
      screen.queryByRole("list", { name: "3時間ごとの予想降雪量" }),
    ).toBeNull();
    expect(
      screen.getByRole("radio", { name: "7日間" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(within(rows[0]).getByText("32.4 cm")).toBeTruthy();
    expect(within(rows[0]).getByText("候補あり")).toBeTruthy();
    expect(within(rows[1]).getByText("09〜15時")).toBeTruthy();
    expect(within(rows[2]).getByText("― cm")).toBeTruthy();
    expect(within(rows[2]).getByText("不明")).toBeTruthy();
    expect(within(rows[3]).getByText("11〜14時")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "週間気象予報" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "降雪・除雪の見通しの出典" }),
    ).toBeNull();
    expect(screen.queryByText("候補の条件")).toBeNull();
    expect(
      screen.queryByText("現在の時間帯を含む、新たに降る雪の量です。"),
    ).toBeNull();
    expect(
      screen.queryByText(
        "天候から選んだ目安です。作業の可否は現地で確認してください。",
      ),
    ).toBeNull();
    expect(screen.queryByText("次の候補（気象条件）")).toBeNull();
    expect(container.querySelector(".skeleton")).toBeNull();
    expect(screen.getByText("新潟県長岡市周辺")).toBeTruthy();
    expect(screen.queryByText(/9:00 取得/)).toBeNull();
    expect(screen.queryByText(/安全性を保証/)).toBeNull();
    expect(screen.queryByText("予想降雪量（1日合計）")).toBeNull();
  });

  test("only recommends post-snowfall periods with known calm conditions", () => {
    const snow = weatherFixture.hours![2];
    const dry = {
      ...weatherFixture.hours![3],
      weather_code: 3,
      snowfall_cm: 0,
      precipitation_probability_percent: 20,
      wind_gust_m_s: 4.9,
    };
    const rain = {
      ...weatherFixture.hours![4],
      weather_code: 61,
      snowfall_cm: 0,
      precipitation_probability_percent: 10,
      wind_gust_m_s: 3,
    };
    const missing = { ...weatherFixture.hours![5], snowfall_cm: null };
    const nearOnly = { ...weatherFixture, later_hours: [] };
    const result = snowOutlook(
      { ...nearOnly, hours: [snow, dry, rain, missing] },
      fixtureTime,
      "24h",
    );
    expect(result.windows).toHaveLength(1);
    expect(result.windows[0].start).toBe(result.nextSnow?.end);
    expect(result.windows[0].end - result.windows[0].start).toBe(3_600_000);
    expect(result.total?.snowfall).toBeNull();
    expect(result.incomplete).toBe(true);
    expect(
      snowOutlook(
        { ...nearOnly, hours: [snow, { ...dry, wind_gust_m_s: 5 }] },
        fixtureTime,
        "24h",
      ).windows,
    ).toHaveLength(0);
    expect(
      snowOutlook(
        {
          ...nearOnly,
          hours: [snow, { ...dry, precipitation_probability_percent: 21 }],
        },
        fixtureTime,
        "24h",
      ).windows,
    ).toHaveLength(0);
    const stale = snowOutlook(
      { ...weatherFixture, status: "stale" },
      fixtureTime,
      "7d",
    );
    expect(stale.windows).toHaveLength(0);
    expect(stale.days.every((day) => !day.candidate)).toBe(true);
    expect(snowOutlook(nearOnly, fixtureTime, "7d").days[1].status).toBe(
      "日別候補",
    );
  });

  test("rejects even calm periods before the first snowfall and limits candidates to the selected range", () => {
    const cutoff = Date.parse("2026-12-24T09:00:00+09:00");
    const near = snowOutlook(delayedSnowWeather, fixtureTime, "24h");
    expect(near.nextSnow).toBeNull();
    expect(near.windows).toHaveLength(0);
    const week = snowOutlook(delayedSnowWeather, fixtureTime, "7d");
    expect(week.nextSnow?.start).toBe(cutoff);
    expect(week.nextSnow?.end).toBe(Date.parse("2026-12-24T11:00:00+09:00"));
    expect(week.windows[0].start).toBe(week.nextSnow?.end);
    expect(week.days.slice(0, 3).every((day) => !day.candidate)).toBe(true);
    expect(week.days[3].windows[0].start).toBe(week.nextSnow?.end);
  });

  test("automatically refreshes a fresh forecast after 30 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stale = { ...weatherFixture, status: "stale" };
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(weatherFixture))
      .mockResolvedValueOnce(response(stale));
    vi.stubGlobal("fetch", mock);
    render(<TestOutlook />);
    await act(async () => {});
    expect(
      within(
        screen.getByRole("list", { name: "3時間ごとの予想降雪量" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(8);
    await act(async () => vi.advanceTimersByTimeAsync(1_799_999));
    expect(mock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("前回取得した予報")).toBeTruthy();
    expect(screen.getByText("更新待ち")).toBeTruthy();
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
    render(<TestOutlook />);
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
    expect(screen.getByText("更新待ち")).toBeTruthy();
    expect(
      within(
        screen.getByRole("list", { name: "3時間ごとの予想降雪量" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(8);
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
      const { unmount } = render(<TestOutlook />);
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
