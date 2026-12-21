import { loadRoofRenderer } from "../lib/roof-snow-wasm";

export type CameraAction =
  "left" | "right" | "up" | "down" | "closer" | "farther" | "reset";
export type RoofScene = {
  view: (depthCm: number | null) => void;
  camera: (action: CameraAction) => void;
  dispose: () => void;
};

export async function mountRoofScene(
  host: HTMLElement,
  onSnowError: (failed: boolean) => void,
  onUnavailable: () => void,
): Promise<RoofScene> {
  const { RoofRenderer } = await loadRoofRenderer();
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new RoofRenderer(canvas);
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let frame: number | null = null;
  let disposed = false;

  function render() {
    if (disposed || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      try {
        renderer.draw();
      } catch {
        unavailable();
      }
    });
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    if (
      renderer.resize(
        Math.round(host.clientWidth * ratio),
        Math.round(host.clientHeight * ratio),
      )
    )
      render();
  }

  const observer = new ResizeObserver(resize);
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      renderer.pointer_down(event.pointerId, event.clientX, event.clientY);
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (
        renderer.pointer_move(
          event.pointerId,
          event.clientX,
          event.clientY,
          canvas.clientHeight,
        )
      )
        render();
    },
    options,
  );
  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const) {
    canvas.addEventListener(
      type,
      (event) => renderer.pointer_up(event.pointerId),
      options,
    );
  }
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (renderer.wheel(event.deltaY, event.deltaMode)) render();
    },
    { ...options, passive: false },
  );
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    observer.disconnect();
    listeners.abort();
    try {
      renderer.free();
    } finally {
      canvas.remove();
    }
  }

  function unavailable() {
    host.dataset.snowDepth = "unavailable";
    try {
      dispose();
    } finally {
      onUnavailable();
    }
  }

  canvas.addEventListener("webglcontextlost", unavailable, options);

  host.dataset.snowDepth = "unavailable";
  host.append(canvas);
  observer.observe(host);
  resize();
  render();

  return {
    view(depthCm) {
      if (disposed) return;
      try {
        if (renderer.set_depth(depthCm ?? undefined)) render();
        host.dataset.snowDepth =
          depthCm === null ? "unavailable" : String(depthCm);
        onSnowError(false);
      } catch {
        host.dataset.snowDepth = "unavailable";
        onSnowError(true);
        render();
      }
    },
    camera(action) {
      if (!disposed && renderer.camera(action)) render();
    },
    dispose,
  };
}
