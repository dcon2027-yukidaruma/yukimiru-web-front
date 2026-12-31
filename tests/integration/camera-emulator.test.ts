import { createServer } from "node:http";
import { expect, test } from "vitest";
import {
  fetchCameraFrame,
  localCameraOrigin,
  piPairing,
} from "../../lib/camera-preview";
import { fixture } from "../fixtures";

const endpoint = process.env.EK_RA8P1_EMULATOR_URL ?? "http://127.0.0.1:8781";
const signal = () => AbortSignal.timeout(5_000);

test("reads the first and latest Go emulator frames through the web client", async () => {
  expect(localCameraOrigin(endpoint)).toBe(endpoint);
  expect(localCameraOrigin("https://camera.example")).toBeNull();
  expect(localCameraOrigin("not a URL")).toBeNull();
  expect(localCameraOrigin(undefined)).toBeNull();

  const first = await fetchCameraFrame(endpoint, 0, signal());
  const latest = await fetchCameraFrame(endpoint, "latest", signal());
  expect(first).toMatchObject({
    device_id: "roof-01",
    frame_index: 0,
    frame_count: 4,
    footage: "synthetic",
    source: "simulation",
  });
  expect(latest.frame_index).toBe(3);
  expect(latest.cells).toHaveLength(9);
  expect(latest.cells[8]?.snow_fraction).toBeNull();
  const png = Buffer.from(latest.image_png_base64, "base64");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([720, 480]);
  expect(latest.image_png_base64).not.toBe(first.image_png_base64);

  if (!fixture.latest) throw new Error("Missing simulation fixture");
  const sample = {
    ...fixture.latest,
    observed_at: latest.observed_at,
    source: latest.source,
    device_id: latest.device_id,
  };
  expect(piPairing(latest, sample, false)).toContain("照合済み");
  expect(piPairing(latest, null, false)).toContain("Pi計測がありません");
  expect(piPairing(latest, sample, true)).toContain("照合を保留");
  expect(piPairing(latest, { ...sample, device_id: "other" }, false)).toContain(
    "異なります",
  );
  expect(
    piPairing(
      latest,
      { ...sample, observed_at: "2000-01-01T00:00:00Z" },
      false,
    ),
  ).toContain("一致しません");
});

test("rejects unavailable and malformed frames at the HTTP boundary", async () => {
  await expect(fetchCameraFrame(endpoint, 999, signal())).rejects.toThrow(
    "Camera frame unavailable",
  );
  const frame = await fetchCameraFrame(endpoint, 0, signal());
  const proxy = createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ ...frame, frame_index: 1 }));
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("No address");
    await expect(
      fetchCameraFrame(`http://127.0.0.1:${address.port}`, 0, signal()),
    ).rejects.toThrow("Invalid camera frame");
  } finally {
    await new Promise<void>((resolve, reject) =>
      proxy.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
