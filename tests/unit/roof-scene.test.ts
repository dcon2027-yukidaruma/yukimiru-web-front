import { afterEach, expect, test, vi } from "vitest";
import { mountRoofScene } from "../../app/roof-scene";
import { loadRoofRenderer } from "../../lib/roof-snow-wasm";

const fake = vi.hoisted(() => ({
  resize: vi.fn(() => true),
  set_depth: vi.fn<(depth?: number) => boolean>(() => true),
  camera: vi.fn(() => true),
  pointer_down: vi.fn(),
  pointer_move: vi.fn(() => true),
  pointer_up: vi.fn(),
  wheel: vi.fn(() => true),
  draw: vi.fn(),
  free: vi.fn(),
}));
vi.mock("../../lib/roof-snow-wasm", () => ({
  loadRoofRenderer: vi.fn(async () => ({
    RoofRenderer: class {
      constructor() {
        Object.assign(this, fake);
      }
    },
  })),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.replaceChildren();
});

async function setupScene() {
  vi.useFakeTimers();
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const onSnowError = vi.fn();
  const onUnavailable = vi.fn();
  const scene = await mountRoofScene(host, onSnowError, onUnavailable);
  const canvas = host.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  return {
    host,
    canvas,
    scene,
    resize,
    disconnect,
    onSnowError,
    onUnavailable,
  };
}

test("forwards camera and pointer actions and coalesces drawing into one frame", async () => {
  const { canvas, scene, resize, disconnect } = await setupScene();
  vi.advanceTimersToNextFrame();
  expect(fake.draw).toHaveBeenCalledTimes(1);
  for (const action of [
    "left",
    "right",
    "up",
    "down",
    "closer",
    "farther",
    "reset",
  ] as const) {
    scene.camera(action);
    expect(fake.camera).toHaveBeenLastCalledWith(action);
  }
  resize();
  canvas.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 1, clientX: 5, clientY: 10 }),
  );
  canvas.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: 20 }),
  );
  canvas.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
  expect(fake.pointer_down).toHaveBeenCalledWith(1, 5, 10);
  expect(fake.pointer_move).toHaveBeenCalledWith(1, 10, 20, 0);
  expect(fake.pointer_up).toHaveBeenCalledWith(1);
  const wheel = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
  canvas.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(fake.wheel).toHaveBeenCalledWith(100, 0);
  vi.advanceTimersToNextFrame();
  expect(fake.draw).toHaveBeenCalledTimes(2);
  fake.camera.mockReturnValueOnce(false);
  scene.camera("reset");
  vi.advanceTimersToNextFrame();
  expect(fake.draw).toHaveBeenCalledTimes(2);
  scene.camera("left");
  scene.dispose();
  scene.dispose();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(fake.free).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  canvas.dispatchEvent(new WheelEvent("wheel"));
  expect(fake.wheel).toHaveBeenCalledOnce();
});

test("passes current depth to Rust, clears on missing readings, retries failures and handles context loss", async () => {
  const { scene, host, canvas, onSnowError, onUnavailable } =
    await setupScene();
  expect(host.dataset.snowDepth).toBe("unavailable");
  scene.view(40);
  expect(fake.set_depth).toHaveBeenLastCalledWith(40);
  expect(host.dataset.snowDepth).toBe("40");
  fake.set_depth.mockImplementationOnce(() => {
    throw new Error("render failed");
  });
  scene.view(50);
  expect(host.dataset.snowDepth).toBe("unavailable");
  expect(onSnowError).toHaveBeenLastCalledWith(true);
  scene.view(50);
  expect(host.dataset.snowDepth).toBe("50");
  expect(onSnowError).toHaveBeenLastCalledWith(false);
  scene.view(0);
  expect(host.dataset.snowDepth).toBe("0");
  scene.view(null);
  expect(fake.set_depth).toHaveBeenLastCalledWith(undefined);
  expect(host.dataset.snowDepth).toBe("unavailable");
  canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(onUnavailable).toHaveBeenCalledOnce();
  expect(fake.free).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  scene.dispose();
  scene.view(40);
  scene.camera("left");
  expect(host.querySelector("canvas")).toBeNull();
  expect(fake.set_depth).toHaveBeenCalledTimes(5);
});

test("a drawing failure releases resources and reports the unavailable renderer", async () => {
  const { host, onUnavailable, scene } = await setupScene();
  fake.draw.mockImplementationOnce(() => {
    throw new Error("draw failed");
  });
  vi.advanceTimersToNextFrame();
  expect(onUnavailable).toHaveBeenCalledOnce();
  expect(fake.free).toHaveBeenCalledOnce();
  expect(host.querySelector("canvas")).toBeNull();
  scene.dispose();
});

test("initialization failure leaves the host empty", async () => {
  const host = document.createElement("div");
  vi.mocked(loadRoofRenderer).mockRejectedValueOnce(
    new Error("download failed"),
  );
  await expect(mountRoofScene(host, vi.fn(), vi.fn())).rejects.toThrow(
    "download failed",
  );
  expect(host.children).toHaveLength(0);
});
