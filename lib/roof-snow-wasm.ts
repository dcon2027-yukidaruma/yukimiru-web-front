export type SnowMeshInput = {
  depthMeters: number;
  roofHalfWidth: number;
  roofHalfLength: number;
  ridgeHeight: number;
  eaveHeight: number;
  resolution?: number;
};

export type SnowMesh = {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
};

type RoofSnowExports = {
  memory: WebAssembly.Memory;
  generate_mesh: (
    depth: number,
    halfWidth: number,
    halfLength: number,
    ridgeHeight: number,
    eaveHeight: number,
    resolution: number,
  ) => number;
  positions_ptr: () => number;
  normals_ptr: () => number;
  position_count: () => number;
  indices_ptr: () => number;
  index_count: () => number;
};

let runtime: Promise<RoofSnowExports> | undefined;

function loadRuntime(): Promise<RoofSnowExports> {
  if (!runtime) {
    runtime = fetch("/wasm/roof_snow.wasm")
      .then(async (response) => {
        if (!response.ok) throw new Error("Roof snow WebAssembly unavailable");
        const { instance } = await WebAssembly.instantiate(
          await response.arrayBuffer(),
        );
        return instance.exports as unknown as RoofSnowExports;
      })
      .catch((error: unknown) => {
        // Let a subsequent interaction retry after a transient load failure.
        runtime = undefined;
        throw error;
      });
  }
  return runtime;
}

/**
 * Generate the illustrated roof snow surface in the Rust WebAssembly kernel.
 * Caller supplies the estimated snow depth calculated from a measured distance;
 * this module only generates geometry and does not predict snow removal needs.
 */
export async function generateSnowMesh({
  depthMeters,
  roofHalfWidth,
  roofHalfLength,
  ridgeHeight,
  eaveHeight,
  resolution = 48,
}: SnowMeshInput): Promise<SnowMesh> {
  const wasm = await loadRuntime();
  if (
    !Number.isInteger(resolution) ||
    resolution < 4 ||
    resolution > 128 ||
    wasm.generate_mesh(
      depthMeters,
      roofHalfWidth,
      roofHalfLength,
      ridgeHeight,
      eaveHeight,
      resolution,
    ) !== 1
  ) {
    throw new RangeError("Invalid roof snow mesh parameters");
  }
  // Copy immediately: another generation may reuse the WebAssembly memory.
  const positions = new Float32Array(
    wasm.memory.buffer,
    wasm.positions_ptr(),
    wasm.position_count(),
  ).slice();
  const normals = new Float32Array(
    wasm.memory.buffer,
    wasm.normals_ptr(),
    wasm.position_count(),
  ).slice();
  const indices = new Uint32Array(
    wasm.memory.buffer,
    wasm.indices_ptr(),
    wasm.index_count(),
  ).slice();
  return { positions, normals, indices };
}
