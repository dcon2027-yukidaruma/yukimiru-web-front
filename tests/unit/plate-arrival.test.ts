import { expect, test } from "vitest";
import { plateArrival } from "../../lib/plate-arrival";

const hour = (snowfall_cm: number, temperature_c: number) => ({
  snowfall_cm,
  temperature_c,
});

// Golden outputs from the Python snow-removal-v1-f4bfc79dbcfc model:
// for each prefix k, f = mass_features(readings, forecast[:k], threshold)[:6]
// and p = _probability(_network(load_model().mass_layers, f)).
// Temperature above zero after snow checks that peak gain is preserved.
test("matches the Python arrival network for each forecast prefix", () => {
  const hours = [
    hour(9, -2),
    hour(0, 7),
    hour(3, 0),
    hour(8, 1),
    hour(0, 15),
    hour(0, 10),
  ];
  const expected = [
    0.00019372951402030623, 0.00016373768918092151, 0.0022911375891552558,
    0.9476211091167617, 0.9144215296333705, 0.8818864208661449,
  ];
  const result = plateArrival(0.8, 1.35, hours);
  expect(result.reachedHour).toBe(4);
  expect(result.scores).toHaveLength(expected.length);
  for (const [i, p] of expected.entries()) {
    expect(result.scores[i]).toBeCloseTo(p, 13);
  }
  expect(plateArrival(0.8, 1.35, hours.slice(0, 3))).toEqual({
    reachedHour: null,
    scores: result.scores.slice(0, 3),
  });
});

test("distinguishes an already reached threshold from hour one", () => {
  const hours = [hour(5, -5)];
  for (const kg of [1, 15]) {
    expect(plateArrival(kg, 1, hours)).toEqual({ reachedHour: 0, scores: [] });
  }
  const first = plateArrival(0.99, 1, hours);
  expect(first.reachedHour).toBe(1);
  expect(first.scores[0]).toBeCloseTo(0.9999976135496987, 13);
});

test("uses the full 72 hours when supplied and does not extend partial data", () => {
  const snow = Array(72).fill(hour(0.44, -6));
  expect(plateArrival(0.823, 1.35, snow.slice(0, 32)).reachedHour).toBeNull();
  const full = plateArrival(0.823, 1.35, snow);
  expect(full.reachedHour).toBe(33);
  expect(full.scores).toHaveLength(72);
  expect(full.scores[71]).toBeCloseTo(0.9999972496914269, 13);
  const dry = plateArrival(0, 1.35, Array(72).fill(hour(0, -10)));
  expect(dry.reachedHour).toBeNull();
  expect(dry.scores[71]).toBeCloseTo(9.066330974682448e-14, 24);
});

test("rejects out-of-range masses, holes and invalid weather even after arrival", () => {
  const ok = hour(0, 0);
  for (const [mass, limit] of [
    [-1, 1],
    [NaN, 1],
    [Infinity, 1],
    [15.1, 1],
    [1, NaN],
    [1, 0],
    [1, 16],
  ]) {
    expect(() => plateArrival(mass, limit, [ok])).toThrow(RangeError);
  }
  for (const bad of [
    [],
    Array(73).fill(ok),
    Array(2),
    [ok, null],
    [ok, hour(-1, 0)],
    [ok, hour(1001, 0)],
    [hour(NaN, 0)],
    [hour(0, Infinity)],
    [hour(0, -101)],
    [hour(0, 101)],
    [hour(0, NaN)],
  ]) {
    expect(() => plateArrival(2, 1, bad)).toThrow(RangeError);
  }
  expect(plateArrival(0, 15, [hour(1000, -100)]).reachedHour).toBe(1);
  expect(plateArrival(0, 0.01, [hour(0, 100)]).scores).toHaveLength(1);
});
