import type { WeatherForecast } from "../lib/weather";

export const weatherFixture: WeatherForecast = {
  status: "fresh",
  location: "新潟県長岡市周辺",
  provider: "Open-Meteo",
  source_url: "https://open-meteo.com/",
  fetched_at: "2026-12-21T00:00:00Z",
  current: {
    time: "2026-12-21T09:00:00+09:00",
    weather_code: 73,
    temperature_c: -2.5,
    wind_speed_m_s: 4.2,
    wind_gust_m_s: 6.2,
  },
  hours: Array.from({ length: 24 }, (_, index) => ({
    time: `${new Date(Date.UTC(2026, 11, 21, 10 + index)).toISOString().slice(0, 19)}+09:00`,
    weather_code: index < 3 ? 73 : 3,
    temperature_c: index < 3 ? -2.5 : 1,
    snowfall_cm: index < 3 ? 1.2 : 0,
    precipitation_probability_percent: index < 3 ? 85 : 15,
    wind_gust_m_s: index === 1 ? null : index < 3 ? 6.2 : 3.6,
  })),
  later_hours: Array.from({ length: 134 }, (_, index) => {
    const end = new Date(Date.UTC(2026, 11, 22, 10 + index));
    const start = new Date(end.getTime() - 3_600_000);
    const date = start.getUTCDate();
    const hour = start.getUTCHours();
    const missing = date === 23;
    const calm = date === 22 || (date === 24 && hour >= 11 && hour < 14);
    return {
      time: `${end.toISOString().slice(0, 19)}+09:00`,
      weather_code: missing ? null : calm ? 3 : 73,
      temperature_c: missing ? null : 1,
      snowfall_cm: missing ? null : calm ? 0 : 1.2,
      precipitation_probability_percent: missing ? null : calm ? 15 : 85,
      wind_gust_m_s: missing ? null : calm ? 3.6 : 6.2,
    };
  }),
  days: [
    {
      date: "2026-12-21",
      weather_code: 75,
      temperature_min_c: -8,
      temperature_max_c: 0,
      snowfall_cm: 32.4,
      precipitation_probability_percent: 100,
      wind_gust_max_m_s: 21.2,
    },
    {
      date: "2026-12-22",
      weather_code: 0,
      temperature_min_c: -5,
      temperature_max_c: 4,
      snowfall_cm: 0,
      precipitation_probability_percent: 0,
      wind_gust_max_m_s: 0,
    },
    {
      date: "2026-12-23",
      weather_code: null,
      temperature_min_c: null,
      temperature_max_c: null,
      snowfall_cm: null,
      precipitation_probability_percent: null,
      wind_gust_max_m_s: null,
    },
    ...[2, 63, 86, 97].map((code, index) => ({
      date: `2026-12-${index + 24}`,
      weather_code: code,
      temperature_min_c: -4,
      temperature_max_c: 7,
      snowfall_cm: 5,
      precipitation_probability_percent: 40,
      wind_gust_max_m_s: 8,
    })),
  ],
};

export const unavailableWeather: WeatherForecast = {
  ...weatherFixture,
  status: "unavailable",
  fetched_at: null,
  current: null,
  hours: [],
  later_hours: [],
  days: [],
};

const snowStarts = Date.parse("2026-12-24T09:00:00+09:00");
const calmBeforeSnow = (hour: NonNullable<WeatherForecast["hours"]>[number]) =>
  Date.parse(hour.time) <= snowStarts
    ? {
        ...hour,
        weather_code: 3,
        snowfall_cm: 0,
        precipitation_probability_percent: 0,
        wind_gust_m_s: 2,
      }
    : hour;

export const delayedSnowWeather: WeatherForecast = {
  ...weatherFixture,
  hours: weatherFixture.hours!.map(calmBeforeSnow),
  later_hours: weatherFixture.later_hours!.map(calmBeforeSnow),
  days: weatherFixture.days.map((day, index) =>
    index < 3
      ? {
          ...day,
          weather_code: 3,
          snowfall_cm: 0,
          precipitation_probability_percent: 0,
          wind_gust_max_m_s: 2,
        }
      : day,
  ),
};
