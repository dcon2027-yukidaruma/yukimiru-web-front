import { expect, test } from "vitest";
import type { Dashboard, SensorState, Source } from "../../lib/dashboard";
import {
  calculateSnowDepth,
  parseSnowDepthCalibration,
  type SnowDepthCalibration,
} from "../../lib/snow-depth";

const now = new Date("2026-12-21T03:52:00.000Z");
const calibration: SnowDepthCalibration = {
  deviceId: "roof-01",
  source: "measured",
  referenceDistanceCm: 100,
  direction: "vertical_down",
  calibratedAt: "2026-12-21T03:45:00.000Z",
};

function dataFor(
  distance: unknown,
  status = "ok",
  quality: SensorState = "uncalibrated",
): Dashboard {
  return {
    device_id: "roof-01",
    source: "measured",
    latest: {
      device_id: "roof-01",
      source: "measured",
      observed_at: "2026-12-21T03:51:00.000Z",
      readings: { hc_sr04: { status, values: { distance_cm: distance } } },
    },
    history: [],
    candidates: [],
    stale: false,
    sensor_states: { hc_sr04: quality },
  };
}

test("accepts only explicit device, source, vertical direction and a usable baseline", () => {
  expect(parseSnowDepthCalibration(calibration)).toEqual(calibration);
  expect(
    parseSnowDepthCalibration({
      ...calibration,
      source: "simulation",
      referenceDistanceCm: 2.01,
    }),
  ).not.toBeNull();
  expect(
    parseSnowDepthCalibration({ ...calibration, referenceDistanceCm: 400 }),
  ).not.toBeNull();
  for (const invalid of [
    null,
    123,
    [],
    {},
    { ...calibration, deviceId: "" },
    { ...calibration, deviceId: "roof 1" },
    { ...calibration, deviceId: "a".repeat(65) },
    { ...calibration, source: "forecast" },
    { ...calibration, referenceDistanceCm: "100" },
    { ...calibration, referenceDistanceCm: Number.NaN },
    { ...calibration, referenceDistanceCm: Infinity },
    { ...calibration, referenceDistanceCm: -1 },
    { ...calibration, referenceDistanceCm: 2 },
    { ...calibration, referenceDistanceCm: 400.01 },
    { ...calibration, direction: "vertical_up" },
    { ...calibration, direction: undefined },
    { ...calibration, calibratedAt: 0 },
    { ...calibration, calibratedAt: "invalid" },
    { ...calibration, calibratedAt: "2026-02-30T00:00:00.000Z" },
    { ...calibration, calibratedAt: "2026-12-21" },
  ])
    expect(parseSnowDepthCalibration(invalid)).toBeNull();
});

test("derives a point snow depth from the current HC-SR04 distance", () => {
  expect(calculateSnowDepth(dataFor(90), calibration, false, now)).toEqual({
    status: "available",
    depthCm: 10,
    distanceCm: 90,
  });
  expect(
    calculateSnowDepth(dataFor(89.42, "uncalibrated"), calibration, false, now),
  ).toEqual({ status: "available", depthCm: 10.58, distanceCm: 89.42 });
  expect(calculateSnowDepth(dataFor(100), calibration, false, now)).toEqual({
    status: "available",
    depthCm: 0,
    distanceCm: 100,
  });
  expect(calculateSnowDepth(dataFor(100.01), calibration, false, now)).toEqual({
    status: "out_of_range",
    depthCm: null,
    distanceCm: 100.01,
  });
  expect(
    calculateSnowDepth(
      dataFor(2, "ok", "ok"),
      { ...calibration, referenceDistanceCm: 400 },
      false,
      now,
    ),
  ).toEqual({ status: "available", depthCm: 398, distanceCm: 2 });
  expect(
    calculateSnowDepth(
      dataFor(400),
      { ...calibration, referenceDistanceCm: 400 },
      false,
      now,
    ).depthCm,
  ).toBe(0);
});

test("retains missing states and rejects invalid or disconnected sensor readings", () => {
  for (const invalid of [
    null,
    undefined,
    "90",
    0,
    -1,
    1.99,
    400.01,
    NaN,
    Infinity,
  ])
    expect(
      calculateSnowDepth(dataFor(invalid), calibration, false, now),
    ).toEqual({
      status: "unavailable",
      depthCm: null,
      distanceCm: null,
    });
  for (const quality of ["read_error", "missing", "not_connected"] as const)
    expect(
      calculateSnowDepth(dataFor(80, "ok", quality), calibration, false, now)
        .status,
    ).toBe("unavailable");
  expect(
    calculateSnowDepth(dataFor(80, "read_error"), calibration, false, now)
      .status,
  ).toBe("unavailable");

  const data = dataFor(90);
  const empty = { ...data, latest: null };
  expect(calculateSnowDepth(null, calibration, false, now).status).toBe(
    "unavailable",
  );
  expect(calculateSnowDepth(empty, calibration, false, now).status).toBe(
    "unavailable",
  );
  expect(calculateSnowDepth(empty, null, false, now).status).toBe(
    "unconfigured",
  );
  expect(calculateSnowDepth(data, null, false, now)).toEqual({
    status: "unconfigured",
    depthCm: null,
    distanceCm: 90,
  });
  // A failed latest observation must not fall back to a valid history entry.
  const missing = { ...dataFor(undefined), history: [data.latest!] };
  expect(
    calculateSnowDepth(missing, calibration, false, now).depthCm,
  ).toBeNull();
});

test("applies calibration to only matching device and data source", () => {
  const data = dataFor(90);
  const simulation: Dashboard = {
    ...data,
    source: "simulation",
    latest: { ...data.latest!, source: "simulation" },
  };
  const settingsFor = (source: Source) => ({ ...calibration, source });
  expect(calculateSnowDepth(simulation, calibration, false, now).status).toBe(
    "unconfigured",
  );
  expect(
    calculateSnowDepth(simulation, settingsFor("simulation"), false, now)
      .depthCm,
  ).toBe(10);
  expect(
    calculateSnowDepth(data, settingsFor("simulation"), false, now).status,
  ).toBe("unconfigured");
  expect(
    calculateSnowDepth(
      data,
      { ...calibration, deviceId: "roof-02" },
      false,
      now,
    ).status,
  ).toBe("unconfigured");
  expect(
    calculateSnowDepth(
      { ...data, source: "simulation" },
      calibration,
      false,
      now,
    ).status,
  ).toBe("unavailable");
  expect(
    calculateSnowDepth(
      { ...data, device_id: "roof-02" },
      calibration,
      false,
      now,
    ).status,
  ).toBe("unavailable");
});

test("ignores readings recorded before calibration and invalid timestamps", () => {
  const data = dataFor(90);
  const changed = { ...calibration, calibratedAt: "2026-12-21T03:51:30.000Z" };
  expect(calculateSnowDepth(data, changed, false, now)).toEqual({
    status: "awaiting_reading",
    depthCm: null,
    distanceCm: 90,
  });
  const at = { ...calibration, calibratedAt: data.latest!.observed_at };
  expect(calculateSnowDepth(data, at, false, now).depthCm).toBe(10);
  const future = { ...calibration, calibratedAt: "2026-12-21T03:53:00.000Z" };
  expect(calculateSnowDepth(data, future, false, now).status).toBe(
    "unconfigured",
  );
  expect(
    calculateSnowDepth(data, calibration, false, new Date(NaN)).status,
  ).toBe("unavailable");
  const observationAt = (observed_at: string) => ({
    ...data,
    latest: { ...data.latest!, observed_at },
  });
  expect(
    calculateSnowDepth(observationAt("invalid"), calibration, false, now)
      .status,
  ).toBe("unavailable");
  expect(
    calculateSnowDepth(
      observationAt("2026-12-21T03:52:00.001Z"),
      calibration,
      false,
      now,
    ).status,
  ).toBe("unavailable");
  expect(
    calculateSnowDepth(
      observationAt("2026-12-21T03:41:59.999Z"),
      calibration,
      false,
      now,
    ).status,
  ).toBe("stale");
  const earlier = { ...calibration, calibratedAt: "2026-12-21T03:00:00.000Z" };
  expect(
    calculateSnowDepth(
      observationAt("2026-12-21T03:42:00.000Z"),
      earlier,
      false,
      now,
    ).status,
  ).toBe("available");
  expect(
    calculateSnowDepth({ ...data, stale: true }, calibration, false, now),
  ).toEqual({ status: "stale", depthCm: null, distanceCm: null });
  expect(calculateSnowDepth(data, calibration, true, now)).toEqual({
    status: "stale",
    depthCm: null,
    distanceCm: null,
  });
});
