import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { WeatherForecast } from "../../app/weather-forecast";
import {
  fetchWeather,
  formatForecastDate,
  formatForecastHour,
  parseWeather,
  weatherForCode,
} from "../../lib/weather";
import { unavailableWeather, weatherFixture } from "../weather-fixture";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const response = (value: unknown) => new Response(JSON.stringify(value));

describe("weather contract", () => {
  test("validates actual, missing and zero values; dates and WMO labels", () => {
    expect(parseWeather(weatherFixture)).toEqual(weatherFixture);
    const { current, hours, ...legacy } = weatherFixture;
    expect(parseWeather(legacy)).toEqual(legacy);
    expect(formatForecastHour(hours![14].time)).toEqual({
      date: "12/21",
      range: "23:00〜00:00",
    });
    expect(formatForecastHour(hours![15].time)).toEqual({
      date: "12/22",
      range: "00:00〜01:00",
    });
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
    expect(weatherForCode(0).label).toBe("快晴");
    expect(weatherForCode(75).label).toBe("強い雪");
    expect(weatherForCode(97).label).toBe("激しい雷雨");
    expect(weatherForCode(null).label).toBe("天気不明");
    expect(weatherForCode(11).label).toBe("天気不明");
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
  test("shows seven dates, units, source, timestamp, nulls and zero", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(weatherFixture)));
    const { container } = render(<WeatherForecast />);
    expect(screen.getByText("気象予報を読み込んでいます…")).toBeTruthy();
    const placeholders = container.querySelectorAll("ul[aria-hidden='true']");
    expect(placeholders).toHaveLength(2);
    expect(placeholders[0].children).toHaveLength(24);
    expect(placeholders[1].children).toHaveLength(7);
    expect(
      container.querySelector("[class*='currentMain'] .skeleton"),
    ).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    const dayList = await screen.findByRole("list", { name: /日別の気象予報/ });
    const days = within(dayList).getAllByRole("listitem");
    expect(
      screen.getByRole("heading", { name: "現在の気象状況" }),
    ).toBeTruthy();
    expect(screen.getByText("4.2")).toBeTruthy();
    const hours = within(
      screen.getByRole("list", { name: /時間別の気象予報/ }),
    ).getAllByRole("listitem");
    expect(hours).toHaveLength(24);
    expect(within(hours[0]).getByText("09:00〜10:00")).toBeTruthy();
    expect(within(hours[0]).getByText("1.2")).toBeTruthy();
    expect(within(hours[1]).getByText("―")).toBeTruthy();
    expect(days).toHaveLength(7);
    expect(container.querySelector(".skeleton")).toBeNull();
    expect(screen.getByText("新潟県長岡市周辺")).toBeTruthy();
    expect(within(days[0]).getByText("強い雪")).toBeTruthy();
    expect(within(days[0]).getByText("32.4")).toBeTruthy();
    expect(within(days[0]).getByText("-8")).toBeTruthy();
    expect(within(days[1]).getAllByText("0")).toHaveLength(3);
    expect(within(days[2]).getByText("天気不明")).toBeTruthy();
    expect(
      within(days[2])
        .getAllByRole("definition")
        .every((metric) => metric.textContent?.includes("―")),
    ).toBe(true);
    expect(
      screen.getByRole("link", { name: "気象予報の出典" }).getAttribute("href"),
    ).toMatch(/^\/settings\/?#data-sources$/);
    expect(screen.getByText(/9:00 取得/)).toBeTruthy();
    expect(screen.queryByText(/JST|Open-Meteo/)).toBeNull();
  });

  test("automatically refreshes a fresh forecast after 30 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stale = { ...weatherFixture, status: "stale" };
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response(weatherFixture))
      .mockResolvedValueOnce(response(stale));
    vi.stubGlobal("fetch", mock);
    render(<WeatherForecast />);
    await act(async () => {});
    expect(
      within(screen.getByRole("list", { name: /日別の気象予報/ })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(7);
    await act(async () => vi.advanceTimersByTimeAsync(1_799_999));
    expect(mock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("前回取得した予報")).toBeTruthy();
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
    render(<WeatherForecast />);
    await act(async () => {});
    expect(screen.getByText(/気象予報を取得できませんでした/)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/気象予報を取得できませんでした/)).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("前回取得した予報")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: /日別の気象予報/ })).getAllByRole(
        "listitem",
      ),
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
      const { unmount } = render(<WeatherForecast />);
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
