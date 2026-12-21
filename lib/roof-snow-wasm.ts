type RendererModule = typeof import("./generated/roof_renderer.js");

let runtime: Promise<RendererModule> | undefined;

export function loadRoofRenderer(): Promise<RendererModule> {
  runtime ??= import("./generated/roof_renderer.js")
    .then(async (module) => {
      await module.default({ module_or_path: "/wasm/roof_renderer.wasm" });
      return module;
    })
    .catch((error: unknown) => {
      runtime = undefined;
      throw error;
    });
  return runtime;
}
