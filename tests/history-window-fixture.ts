import type { Sample } from "../lib/dashboard";
import { fixture } from "./fixtures";

export const day = "2026-12-21";
const midnight = Date.parse(day + "T00:00:00+09:00");
export const atMinute = (n: number) =>
  new Date(midnight + n * 60_000).toISOString();

// Keep adjacent days in R2 so truncated listings exercise both JST boundaries.
export function historyBucket(times: string[], largeFirst = false) {
  const rows = new Map<string, Sample>();
  for (const observed_at of [
    atMinute(1440),
    ...times.toReversed(),
    atMinute(-1),
  ]) {
    const micros =
      BigInt(Date.parse(observed_at)) * 1000n +
      BigInt(observed_at.match(/\.\d{3}(\d{3})/)?.[1] ?? "0");
    const key = `readings/v1/simulation/cm9vZi0wMQ/${((1n << 63n) - 1n - micros).toString().padStart(20, "0")}.json`;
    rows.set(key, {
      ...fixture.latest!,
      observed_at,
      readings: { am2302: fixture.latest!.readings.am2302 },
    });
  }
  const objects = Array.from(rows.keys(), (key, index) => ({
    key,
    size: largeFirst && index === 1 ? 4 * 1024 * 1024 : 200,
  }));
  const bucket = {
    async list({
      startAfter = "",
      limit,
    }: {
      startAfter?: string;
      limit: number;
    }) {
      const eligible = objects.filter(({ key }) => key > startAfter);
      return {
        objects: eligible.slice(0, limit),
        truncated: eligible.length > limit,
      };
    },
    async get(key: string) {
      return { json: async () => rows.get(key) };
    },
  };
  return bucket;
}
