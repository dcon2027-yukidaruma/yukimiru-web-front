import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import { mountRoofScene } from "../../app/roof-scene";
import {
  buildHouseModel,
  disposeModel,
  roofDimensions,
} from "../../app/roof-model";
import { generateSnowMesh } from "../../lib/roof-snow-wasm";

const renders: { updateShadows: boolean }[] = [];

function nextFrame() {
  vi.advanceTimersToNextFrame();
  return renders.splice(0);
}

vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof THREE>();
  class Renderer {
    domElement = document.createElement("canvas");
    shadowMap = {
      enabled: false,
      type: 0,
      autoUpdate: false,
      needsUpdate: false,
    };
    setPixelRatio = vi.fn();
    setClearColor = vi.fn();
    render() {
      renders.push({ updateShadows: this.shadowMap.needsUpdate });
      this.shadowMap.needsUpdate = false;
    }
    setSize = vi.fn();
    dispose = vi.fn();
  }
  return { ...actual, WebGLRenderer: Renderer };
});
vi.mock("../../lib/roof-snow-wasm", () => ({ generateSnowMesh: vi.fn() }));

afterEach(() => {
  renders.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.replaceChildren();
});

test("procedural house contains both roof slopes and can release resources", () => {
  const house = buildHouseModel();
  const bounds = new THREE.Box3().setFromObject(house.group);
  expect(bounds.max.y).toBeGreaterThanOrEqual(roofDimensions.ridgeHeight - 0.1);
  expect(bounds.max.x - bounds.min.x).toBeCloseTo(10.3);
  expect(house.group.children.length).toBeGreaterThan(50);
  const geometry = (house.group.children[0] as THREE.Mesh).geometry;
  const dispose = vi.spyOn(geometry, "dispose");
  house.group.add(new THREE.Group());
  const multi = new THREE.Mesh(new THREE.BoxGeometry(), [
    new THREE.MeshBasicMaterial(),
    new THREE.MeshBasicMaterial(),
  ]);
  house.group.add(multi);
  disposeModel(house.group);
  expect(dispose).toHaveBeenCalledOnce();
});

function setupScene() {
  vi.useFakeTimers();
  let resize!: () => void;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const mesh = {
    positions: new Float32Array([0, 4, 0, 1, 4, 0, 0, 4, 1]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
  };
  vi.mocked(generateSnowMesh).mockResolvedValue(mesh);
  const onSnowError = vi.fn();
  const onUnavailable = vi.fn();
  const scene = mountRoofScene(host, onSnowError, onUnavailable);
  return { host, scene, resize, mesh, onSnowError, onUnavailable };
}

test("OrbitControls changes render once per frame and resize preserves shadows", () => {
  const { host, scene, resize } = setupScene();
  resize();
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  for (const action of [
    "left",
    "closer",
    "reset",
    "right",
    "up",
    "down",
    "farther",
  ] as const) {
    scene.camera(action);
    expect(nextFrame()).toEqual([{ updateShadows: false }]);
  }
  scene.camera("left");
  scene.camera("closer");
  scene.camera("up");
  expect(nextFrame()).toEqual([{ updateShadows: false }]);

  const canvas = host.querySelector("canvas")!;
  canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  expect(nextFrame()).toEqual([{ updateShadows: false }]);

  Object.defineProperty(host, "clientWidth", { value: 360 });
  resize();
  expect(nextFrame()).toEqual([{ updateShadows: false }]);
  scene.camera("reset");
  scene.dispose();
  expect(vi.getTimerCount()).toBe(0);
  expect(nextFrame()).toEqual([]);
});

test("unchanged depth skips rendering and shadow updates, failed snow generation can retry", async () => {
  const { host, scene, onSnowError } = setupScene();
  expect(host.querySelector("canvas")).toBeTruthy();
  expect(host.dataset.snowDepth).toBe("unavailable");
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  scene.view(null);
  expect(generateSnowMesh).not.toHaveBeenCalled();
  expect(nextFrame()).toEqual([]);
  scene.view(40);
  scene.view(40);
  await Promise.resolve();
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  expect(host.dataset.snowDepth).toBe("40");
  expect(generateSnowMesh).toHaveBeenCalledWith({
    ...roofDimensions,
    depthMeters: 0.4,
    resolution: 48,
  });
  scene.view(40);
  expect(nextFrame()).toEqual([]);
  expect(generateSnowMesh).toHaveBeenCalledOnce();
  scene.camera("left");
  expect(nextFrame()).toEqual([{ updateShadows: false }]);
  expect(host.dataset.snowDepth).toBe("40");

  scene.camera("closer");
  scene.view(50);
  await Promise.resolve();
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  expect(host.dataset.snowDepth).toBe("50");

  vi.mocked(generateSnowMesh).mockRejectedValueOnce(
    new Error("WASM not available"),
  );
  scene.view(80);
  await Promise.resolve();
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  expect(onSnowError).toHaveBeenLastCalledWith(true);
  expect(host.dataset.snowDepth).toBe("unavailable");
  scene.view(80);
  await Promise.resolve();
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  expect(host.dataset.snowDepth).toBe("80");
  expect(onSnowError).toHaveBeenLastCalledWith(false);

  scene.view(0);
  expect(nextFrame()).toEqual([{ updateShadows: true }]);
  scene.view(0);
  expect(nextFrame()).toEqual([]);
  expect(host.dataset.snowDepth).toBe("0");
  scene.view(null);
  expect(host.dataset.snowDepth).toBe("unavailable");
  scene.dispose();
});

test("scene ignores stale geometry, reports context loss and disposes", async () => {
  const { host, scene, onUnavailable, mesh } = setupScene();
  let finish: (value: typeof mesh) => void;
  vi.mocked(generateSnowMesh).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  scene.view(100);
  scene.view(null);
  finish!(mesh);
  await Promise.resolve();
  expect(host.dataset.snowDepth).toBe("unavailable");
  (host.querySelector("canvas") as HTMLCanvasElement).dispatchEvent(
    new Event("webglcontextlost"),
  );
  expect(onUnavailable).toHaveBeenCalledOnce();
  scene.dispose();
  expect(host.querySelector("canvas")).toBeNull();
});
