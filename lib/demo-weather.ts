import type { OutlookForecast, WeatherDay, WeatherHour } from "./weather";

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const jstOffset = 9 * hourMs;

export function createDemoWeather(now: number): OutlookForecast {
  const firstHour = Math.floor(now / hourMs) * hourMs;
  const today = Math.floor((now + jstOffset) / dayMs) * dayMs - jstOffset;
  const hours: WeatherHour[] = [];
  const days: WeatherDay[] = [];

  // Start with three hours of snow, followed by calm weather. Additional
  // snowfall later in the week makes the daily outlook useful as well.
  for (let day = 0; day < 7; day++) {
    const start = today + day * dayMs;
    const daily = Array.from({ length: 24 }, (_, hour) => {
      const time = start + hour * hourMs;
      const snowfall =
        time >= firstHour && time < firstHour + 3 * hourMs
          ? 1.2
          : day === 3 && hour < 6
            ? 0.8
            : day === 5 && hour >= 6 && hour < 10
              ? 1
              : 0;
      return {
        time: new Date(time + hourMs).toISOString(),
        weather_code: snowfall > 0 ? 73 : 2,
        temperature_c: snowfall > 0 ? -2 : 1,
        snowfall_cm: snowfall,
        precipitation_probability_percent: snowfall > 0 ? 85 : 10,
        wind_gust_m_s: snowfall > 0 ? 6.2 : 3.4,
      };
    });
    hours.push(...daily.filter((hour) => Date.parse(hour.time) > now));
    const snowfall = daily.reduce((total, hour) => total + hour.snowfall_cm, 0);
    days.push({
      date: new Date(start + jstOffset).toISOString().slice(0, 10),
      weather_code: snowfall > 0 ? 73 : 2,
      temperature_min_c: Math.min(...daily.map((hour) => hour.temperature_c)),
      temperature_max_c: Math.max(...daily.map((hour) => hour.temperature_c)),
      snowfall_cm: Math.round(snowfall * 10) / 10,
      precipitation_probability_percent: Math.max(
        ...daily.map((hour) => hour.precipitation_probability_percent),
      ),
      wind_gust_max_m_s: Math.max(...daily.map((hour) => hour.wind_gust_m_s)),
    });
  }
  return {
    status: "fresh",
    location: "新潟県長岡市周辺",
    hours: hours.slice(0, 24),
    later_hours: hours.slice(24),
    days,
  };
}
