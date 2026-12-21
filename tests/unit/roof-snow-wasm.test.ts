// @vitest-environment node
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

const roof = {
  depthMeters: 0.8,
  roofHalfWidth: 3.35,
  roofHalfLength: 4.25,
  ridgeHeight: 5.8,
  eaveHeight: 3.7,
  resolution: 32,
};

async function binaryResponse() {
  const bytes = await readFile(
    new URL("../../public/wasm/roof_snow.wasm", import.meta.url),
  );
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "application/wasm" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("Rust roof snow mesh in WebAssembly", () => {
  it("returns finite, indexed geometry and copies it out of the reused memory", async () => {
    const fetch = vi.fn(binaryResponse);
    vi.stubGlobal("fetch", fetch);
    const { generateSnowMesh } = await import("../../lib/roof-snow-wasm");
    const first = await generateSnowMesh(roof);
    expect(first.positions.length).toBeGreaterThan(1000);
    expect(first.normals.length).toBe(first.positions.length);
    expect(first.indices.length % 3).toBe(0);
    expect(first.positions.every(Number.isFinite)).toBe(true);
    expect(first.normals.every(Number.isFinite)).toBe(true);
    expect(
      first.indices.every((value) => value < first.positions.length / 3),
    ).toBe(true);
    const saved = first.positions.slice();
    const second = await generateSnowMesh({ ...roof, depthMeters: 1.3 });
    expect(second.positions).not.toEqual(saved);
    expect(first.positions).toEqual(saved);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/wasm/roof_snow.wasm");
  });

  it("handles an empty surface and rejects invalid or oversized inputs", async () => {
    vi.stubGlobal("fetch", vi.fn(binaryResponse));
    const { generateSnowMesh } = await import("../../lib/roof-snow-wasm");
    const empty = await generateSnowMesh({ ...roof, depthMeters: 0 });
    expect(empty.positions.length).toBe(0);
    expect(empty.normals.length).toBe(0);
    expect(empty.indices.length).toBe(0);
    for (const input of [
      { ...roof, depthMeters: -0.1 },
      { ...roof, depthMeters: Number.NaN },
      { ...roof, roofHalfWidth: Number.POSITIVE_INFINITY },
      { ...roof, resolution: 31 },
      { ...roof, resolution: 32.5 },
      { ...roof, resolution: 130 },
    ]) {
      await expect(generateSnowMesh(input)).rejects.toThrow(RangeError);
    }
    const defaults = await generateSnowMesh({ ...roof, resolution: undefined });
    expect(defaults.positions.length).toBeGreaterThan(1000);
  });

  it("can retry after an unavailable WebAssembly asset", async () => {
    const fetch = vi.fn(binaryResponse);
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    const { generateSnowMesh } = await import("../../lib/roof-snow-wasm");
    await expect(generateSnowMesh(roof)).rejects.toThrow(
      "WebAssembly unavailable",
    );
    await expect(generateSnowMesh(roof)).resolves.toMatchObject({
      positions: expect.any(Float32Array),
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
