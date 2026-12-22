import { readApiOrigin } from "./dashboard";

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
  later_hours?: WeatherHour[];
};

// Both the live API and the local sample supply these planning inputs.
export type OutlookForecast = Pick<
  WeatherForecast,
  "status" | "location" | "days" | "hours" | "later_hours"
>;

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

const hourMs = 3_600_000;

export function formatForecastPeriod(start: number, end: number) {
  const date = hourDateFormat.format(start);
  const endDate = hourDateFormat.format(end);
  return {
    date,
    range: `${hourFormat.format(start)}〜${endDate === date ? "" : `${endDate} `}${hourFormat.format(end)}`,
  };
}

function localDate(time: number) {
  return new Date(time + 9 * hourMs).toISOString().slice(0, 10);
}

export type SnowPeriod = {
  start: number;
  end: number;
  snowfall: number | null;
};

export type RemovalWindow = {
  start: number;
  end: number;
  date: string;
};

export type OutlookRange = "24h" | "7d";
type DayCondition = "candidate" | "outside" | "unknown";

// These are planning filters for calm weather, not limits for safe roof work.
const removalConditions = {
  startHour: 9,
  endHour: 15,
  probability: 20,
  gust: 5,
};

function calmWeather(
  code: number | null,
  snowfall: number | null,
  probability: number | null,
  gust: number | null,
): DayCondition {
  if (
    code === null ||
    snowfall === null ||
    probability === null ||
    gust === null
  )
    return "unknown";
  return code <= 3 &&
    snowfall === 0 &&
    probability <= removalConditions.probability &&
    gust < removalConditions.gust
    ? "candidate"
    : "outside";
}

function snowPeriod(hours: WeatherHour[]): SnowPeriod {
  return {
    start: Date.parse(hours[0].time) - hourMs,
    end: Date.parse(hours[hours.length - 1].time),
    snowfall: hours.some((hour) => hour.snowfall_cm === null)
      ? null
      : hours.reduce((sum, hour) => sum + (hour.snowfall_cm ?? 0), 0),
  };
}

export function snowOutlook(
  forecast: OutlookForecast,
  now: number,
  range: OutlookRange,
) {
  const planningHours = [
    ...(forecast.hours ?? []),
    ...(forecast.later_hours ?? []),
  ].filter((hour) => Date.parse(hour.time) > now);
  const hours = range === "24h" ? planningHours.slice(0, 24) : planningHours;
  const today = localDate(now);
  const forecastDays =
    range === "7d" ? forecast.days.filter((day) => day.date >= today) : [];
  const periods: SnowPeriod[] = [];
  if (range === "24h") {
    for (let index = 0; index < hours.length; index += 3) {
      periods.push(snowPeriod(hours.slice(index, index + 3)));
    }
  }
  const firstSnowIndex = hours.findIndex((hour) => (hour.snowfall_cm ?? 0) > 0);
  let nextSnow: SnowPeriod | null = null;
  if (firstSnowIndex >= 0) {
    let end = firstSnowIndex + 1;
    while (end < hours.length && (hours[end].snowfall_cm ?? 0) > 0) end++;
    nextSnow = snowPeriod(hours.slice(firstSnowIndex, end));
  }
  // Daily-only responses cannot identify the hour when snow stops. A later day
  // may still be a planning candidate after the first day with forecast snow.
  const lastHourlyEnd = hours.at(-1)?.time;
  const nextSnowDay = nextSnow
    ? undefined
    : forecastDays.find(
        (day) =>
          (day.snowfall_cm ?? 0) > 0 &&
          (!lastHourlyEnd ||
            (day.date > today &&
              Date.parse(`${day.date}T23:00:00+09:00`) >
                Date.parse(lastHourlyEnd))),
      );
  const snowEnd =
    nextSnow?.end ??
    (nextSnowDay
      ? Date.parse(`${nextSnowDay.date}T00:00:00+09:00`) + 24 * hourMs
      : null);
  const continues =
    nextSnow !== null &&
    planningHours.some(
      (hour) =>
        Date.parse(hour.time) === nextSnow.end + hourMs &&
        (hour.snowfall_cm ?? 0) > 0,
    );
  const missingSnowBeforeForecast = (
    firstSnowIndex < 0 ? hours : hours.slice(0, firstSnowIndex)
  ).some((hour) => hour.snowfall_cm === null);
  const missingDailyForecast =
    !nextSnow &&
    forecastDays.some(
      (day) =>
        (!nextSnowDay || day.date < nextSnowDay.date) &&
        day.snowfall_cm === null &&
        (!lastHourlyEnd ||
          Date.parse(`${day.date}T23:00:00+09:00`) > Date.parse(lastHourlyEnd)),
    );
  const windows: RemovalWindow[] = [];
  for (const hour of hours) {
    const end = Date.parse(hour.time);
    const start = end - hourMs;
    const localHour = new Date(start + 9 * hourMs).getUTCHours();
    const probability = hour.precipitation_probability_percent;
    const gust = hour.wind_gust_m_s;
    if (
      forecast.status !== "fresh" ||
      snowEnd === null ||
      start < snowEnd ||
      start < now ||
      localHour < removalConditions.startHour ||
      localHour >= removalConditions.endHour ||
      probability === null ||
      gust === null ||
      calmWeather(hour.weather_code, hour.snowfall_cm, probability, gust) !==
        "candidate"
    )
      continue;
    const previous = windows.at(-1);
    if (previous?.end === start) {
      previous.end = end;
    } else {
      windows.push({ start, end, date: localDate(start) });
    }
  }
  const days = forecastDays.map((day) => {
    const condition = calmWeather(
      day.weather_code,
      day.snowfall_cm,
      day.precipitation_probability_percent,
      day.wind_gust_max_m_s,
    );
    const dayWindows = windows.filter((window) => window.date === day.date);
    const daylightStart = Date.parse(
      `${day.date}T${String(removalConditions.startHour).padStart(2, "0")}:00:00+09:00`,
    );
    const daylightEnd = Date.parse(
      `${day.date}T${removalConditions.endHour}:00:00+09:00`,
    );
    const remainingStart = Math.max(
      daylightStart,
      Math.ceil(now / hourMs) * hourMs,
    );
    const daylightHours = hours.filter((hour) => {
      const end = Date.parse(hour.time);
      return end > remainingStart && end <= daylightEnd;
    });
    const hasHourlyDaylight =
      daylightHours.length ===
      Math.max(0, (daylightEnd - remainingStart) / hourMs);
    const hourlyMissing = daylightHours.some(
      (hour) =>
        calmWeather(
          hour.weather_code,
          hour.snowfall_cm,
          hour.precipitation_probability_percent,
          hour.wind_gust_m_s,
        ) === "unknown",
    );
    const candidate =
      forecast.status === "fresh" &&
      (dayWindows.length > 0 ||
        (!hasHourlyDaylight &&
          day.date > today &&
          snowEnd !== null &&
          daylightStart >= snowEnd &&
          condition === "candidate"));
    const status =
      forecast.status !== "fresh"
        ? "更新待ち"
        : candidate
          ? dayWindows.length
            ? "候補あり"
            : "日別候補"
          : hasHourlyDaylight
            ? hourlyMissing
              ? "不明"
              : "候補なし"
            : condition === "unknown"
              ? "不明"
              : "要確認";
    return { ...day, windows: dayWindows, candidate, status };
  });
  return {
    total: hours.length ? snowPeriod(hours) : null,
    dailyTotal:
      forecastDays.length &&
      forecastDays.every((day) => day.snowfall_cm !== null)
        ? forecastDays.reduce((sum, day) => sum + (day.snowfall_cm ?? 0), 0)
        : null,
    periods,
    nextSnow,
    nextSnowDay,
    continues,
    incomplete: hours.some((hour) => hour.snowfall_cm === null),
    snowUncertain:
      missingSnowBeforeForecast ||
      missingDailyForecast ||
      (hours.length === 0 && forecastDays.length === 0),
    windows,
    days,
    nextDay: days.find((day) => day.candidate && !day.windows.length),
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

function isHourSeries(value: unknown, maximum: number): value is WeatherHour[] {
  return (
    Array.isArray(value) &&
    value.length <= maximum &&
    value.every(isHour) &&
    value.every(
      (hour, index, hours) =>
        index === 0 ||
        Date.parse(hour.time) - Date.parse(hours[index - 1].time) === hourMs,
    )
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
    (value.hours !== undefined && !isHourSeries(value.hours, 24)) ||
    (value.later_hours !== undefined &&
      (!isHourSeries(value.later_hours, 144) ||
        (value.later_hours.length > 0 &&
          (!isHourSeries(value.hours, 24) ||
            value.hours.length !== 24 ||
            Date.parse(value.later_hours[0].time) -
              Date.parse(value.hours[23].time) !==
              hourMs)))) ||
    (value.status === "fresh" && value.days.length !== 7) ||
    (value.status === "unavailable"
      ? value.days.length !== 0 ||
        value.fetched_at !== null ||
        (value.current !== undefined && value.current !== null) ||
        (Array.isArray(value.hours) && value.hours.length !== 0) ||
        (Array.isArray(value.later_hours) && value.later_hours.length !== 0)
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
  const response = await fetch(new URL("/api/v1/weather", readApiOrigin), {
    signal,
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`気象予報を取得できません（${response.status}）。`);
  return parseWeather(await response.json());
}
