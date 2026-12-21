// @vitest-environment node
import { readFile } from "node:fs/promises";
import { afterEach, expect, test, vi } from "vitest";

async function binaryResponse() {
  const bytes = await readFile(
    new URL("../../lib/generated/roof_renderer_bg.wasm", import.meta.url),
  );
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "application/wasm" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("initializes the actual Rust renderer once after a transient download failure", async () => {
  const fetch = vi.fn(binaryResponse);
  fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  const { loadRoofRenderer } = await import("../../lib/roof-snow-wasm");

  await expect(loadRoofRenderer()).rejects.toThrow();
  const [first, second] = await Promise.all([
    loadRoofRenderer(),
    loadRoofRenderer(),
  ]);
  expect(first).toBe(second);
  expect(first.RoofRenderer).toBeTypeOf("function");
  expect(first.RoofRenderer.prototype.draw).toBeTypeOf("function");
  expect(first.RoofRenderer.prototype.set_depth).toBeTypeOf("function");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(
    new URL("../../lib/generated/roof_renderer_bg.wasm", import.meta.url),
  );
});
