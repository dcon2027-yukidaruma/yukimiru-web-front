import { apiOrigin } from "./dashboard";

export type WeatherDay = {
  date: string;
  weather_code: number | null;
  temperature_min_c: number | null;
  temperature_max_c: number | null;
  snowfall_cm: number | null;
  precipitation_probability_percent: number | null;
  wind_gust_max_m_s: number | null;
};
export type WeatherCurrent = {
  time: string;
  weather_code: number | null;
  temperature_c: number | null;
  wind_speed_m_s: number | null;
  wind_gust_m_s: number | null;
};
export type WeatherHour = {
  time: string;
  weather_code: number | null;
  temperature_c: number | null;
  snowfall_cm: number | null;
  precipitation_probability_percent: number | null;
  wind_gust_m_s: number | null;
};
export type WeatherForecast = {
  status: "fresh" | "stale" | "unavailable";
  location: string;
  provider: "Open-Meteo";
  source_url: "https://open-meteo.com/";
  fetched_at: string | null;
  days: WeatherDay[];
  // Optional while deployments still serve the original day-only contract.
  current?: WeatherCurrent | null;
  hours?: WeatherHour[];
};

type Weather = { icon: string; label: string };

const weatherCodes: Record<number, Weather> = {
  0: { icon: "☀️", label: "快晴" },
  1: { icon: "🌤️", label: "晴れ" },
  2: { icon: "⛅", label: "晴れ間あり" },
  3: { icon: "☁️", label: "くもり" },
  45: { icon: "🌫️", label: "霧" },
  48: { icon: "🌫️", label: "着氷性の霧" },
  51: { icon: "🌧️", label: "霧雨" },
  53: { icon: "🌧️", label: "霧雨" },
  55: { icon: "🌧️", label: "霧雨" },
  56: { icon: "🌧️", label: "着氷性の霧雨" },
  57: { icon: "🌧️", label: "着氷性の霧雨" },
  61: { icon: "🌧️", label: "弱い雨" },
  63: { icon: "🌧️", label: "雨" },
  65: { icon: "🌧️", label: "強い雨" },
  66: { icon: "🌧️", label: "着氷性の雨" },
  67: { icon: "🌧️", label: "着氷性の雨" },
  71: { icon: "🌨️", label: "弱い雪" },
  73: { icon: "🌨️", label: "雪" },
  75: { icon: "🌨️", label: "強い雪" },
  77: { icon: "🌨️", label: "霧雪" },
  80: { icon: "🌧️", label: "にわか雨" },
  81: { icon: "🌧️", label: "にわか雨" },
  82: { icon: "🌧️", label: "激しいにわか雨" },
  85: { icon: "🌨️", label: "にわか雪" },
  86: { icon: "🌨️", label: "強いにわか雪" },
  95: { icon: "⛈️", label: "雷雨" },
  96: { icon: "⛈️", label: "雷雨・ひょう" },
  97: { icon: "⛈️", label: "激しい雷雨" },
  99: { icon: "⛈️", label: "激しい雷雨・ひょう" },
};

const unknownWeather: Weather = { icon: "―", label: "天気不明" };

export function weatherForCode(code: number | null): Weather {
  return code === null
    ? unknownWeather
    : (weatherCodes[code] ?? unknownWeather);
}

const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
  weekday: "short",
});

export function formatForecastDate(value: string): string {
  return dateFormat.format(new Date(`${value}T00:00:00+09:00`));
}

const hourDateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
});
const hourFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatForecastHour(time: string) {
  const end = new Date(time);
  const start = new Date(end.getTime() - 3_600_000);
  return {
    date: hourDateFormat.format(start),
    range: `${hourFormat.format(start)}〜${hourFormat.format(end)}`,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalRange(
  value: unknown,
  min: number,
  max: number,
): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && value >= min && value <= max)
  );
}

function validDate(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

function validCode(value: unknown): value is number | null {
  return (
    value === null || (optionalRange(value, 0, 99) && Number.isInteger(value))
  );
}

function isWeatherTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00\+09:00$/.test(value) &&
    validDate(value.slice(0, 10))
  );
}

function isCurrent(value: unknown): value is WeatherCurrent {
  return (
    isRecord(value) &&
    isWeatherTime(value.time) &&
    validCode(value.weather_code) &&
    optionalRange(value.temperature_c, -100, 100) &&
    optionalRange(value.wind_speed_m_s, 0, 150) &&
    optionalRange(value.wind_gust_m_s, 0, 150)
  );
}

function isHour(value: unknown): value is WeatherHour {
  return (
    isRecord(value) &&
    isWeatherTime(value.time) &&
    value.time.slice(14, 16) === "00" &&
    validCode(value.weather_code) &&
    optionalRange(value.temperature_c, -100, 100) &&
    optionalRange(value.snowfall_cm, 0, 1000) &&
    optionalRange(value.precipitation_probability_percent, 0, 100) &&
    optionalRange(value.wind_gust_m_s, 0, 150)
  );
}

function isDay(value: unknown): value is WeatherDay {
  if (!isRecord(value)) return false;
  const date = value.date;
  const min = value.temperature_min_c;
  const max = value.temperature_max_c;
  return (
    validDate(date) &&
    validCode(value.weather_code) &&
    optionalRange(min, -100, 100) &&
    optionalRange(max, -100, 100) &&
    (min === null || max === null || min <= max) &&
    optionalRange(value.snowfall_cm, 0, 1000) &&
    optionalRange(value.precipitation_probability_percent, 0, 100) &&
    optionalRange(value.wind_gust_max_m_s, 0, 150)
  );
}

export function parseWeather(value: unknown): WeatherForecast {
  if (
    !isRecord(value) ||
    (value.status !== "fresh" &&
      value.status !== "stale" &&
      value.status !== "unavailable") ||
    typeof value.location !== "string" ||
    !value.location.trim() ||
    value.provider !== "Open-Meteo" ||
    value.source_url !== "https://open-meteo.com/" ||
    !Array.isArray(value.days) ||
    value.days.length > 7 ||
    !value.days.every(isDay) ||
    !value.days.every(
      (day, index, days) =>
        index === 0 ||
        Date.parse(day.date) - Date.parse(days[index - 1].date) === 86_400_000,
    ) ||
    (value.current !== undefined &&
      value.current !== null &&
      !isCurrent(value.current)) ||
    (value.hours !== undefined &&
      (!Array.isArray(value.hours) ||
        value.hours.length > 24 ||
        !value.hours.every(isHour) ||
        !value.hours.every(
          (hour, index, hours) =>
            index === 0 ||
            Date.parse(hour.time) - Date.parse(hours[index - 1].time) ===
              3_600_000,
        ))) ||
    (value.status === "fresh" && value.days.length !== 7) ||
    (value.status === "unavailable"
      ? value.days.length !== 0 ||
        value.fetched_at !== null ||
        (value.current !== undefined && value.current !== null) ||
        (Array.isArray(value.hours) && value.hours.length !== 0)
      : !value.days.length ||
        typeof value.fetched_at !== "string" ||
        !Number.isFinite(Date.parse(value.fetched_at)))
  )
    throw new Error("予報のデータ形式が正しくありません。");
  return value as WeatherForecast;
}

export async function fetchWeather(
  signal: AbortSignal,
): Promise<WeatherForecast> {
  const response = await fetch(new URL("/api/v1/weather", apiOrigin), {
    signal,
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`気象予報を取得できません（${response.status}）。`);
  return parseWeather(await response.json());
}
