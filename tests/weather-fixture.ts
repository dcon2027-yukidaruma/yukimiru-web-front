import type { WeatherForecast } from "../lib/weather";

export const weatherFixture: WeatherForecast = {
  status: "fresh",
  location: "新潟県長岡市周辺",
  provider: "Open-Meteo",
  source_url: "https://open-meteo.com/",
  fetched_at: "2026-12-21T00:00:00Z",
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
  days: [],
};
