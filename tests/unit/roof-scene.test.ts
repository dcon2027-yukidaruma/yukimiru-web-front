import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import { roofMarkers } from "../../lib/roof-scenario";
import { mountRoofScene } from "../../app/roof-scene";
import {
  buildHouseModel,
  disposeModel,
  roofDimensions,
} from "../../app/roof-model";
import { generateSnowMesh } from "../../lib/roof-snow-wasm";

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
    render = vi.fn();
    setSize = vi.fn();
    dispose = vi.fn();
  }
  return { ...actual, WebGLRenderer: Renderer };
});
vi.mock("../../lib/roof-snow-wasm", () => ({ generateSnowMesh: vi.fn() }));

afterEach(() => {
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

test("scene renders generated buffers, handles context and async failure, operates camera and disposes", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {}
      observe() {
        this.callback();
      }
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  const overlay = document.createElement("div");
  for (const marker of roofMarkers) {
    const button = document.createElement("button");
    button.dataset.roofMarker = marker.id;
    overlay.append(button);
  }
  document.body.append(host, overlay);
  const mesh = {
    positions: new Float32Array([0, 4, 0, 1, 4, 0, 0, 4, 1]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
  };
  vi.mocked(generateSnowMesh).mockResolvedValue(mesh);
  const onSnowError = vi.fn();
  const onUnavailable = vi.fn();
  const scene = mountRoofScene(host, overlay, onSnowError, onUnavailable);
  expect(host.querySelector("canvas")).toBeTruthy();
  expect(host.dataset.snowDepth).toBe("unavailable");
  scene.view("snow", null, "pi");
  expect(generateSnowMesh).not.toHaveBeenCalled();
  scene.view("snow", 40, "pi");
  await vi.waitFor(() => expect(host.dataset.snowDepth).toBe("40"));
  expect(generateSnowMesh).toHaveBeenCalledWith({
    ...roofDimensions,
    depthMeters: 0.4,
    resolution: 48,
  });
  scene.view("sensors", 40, "hc_sr04");
  for (const action of [
    "left",
    "right",
    "up",
    "down",
    "closer",
    "farther",
    "reset",
  ] as const)
    scene.camera(action);
  const marker = overlay.firstChild as HTMLElement;
  expect(marker.style.left).toContain("%");
  scene.view("sensors", 40, "pi");
  vi.mocked(generateSnowMesh).mockRejectedValueOnce(
    new Error("WASM not available"),
  );
  scene.view("snow", 80, "pi");
  await vi.waitFor(() => expect(onSnowError).toHaveBeenCalledWith(true));
  expect(host.dataset.snowDepth).toBe("unavailable");
  scene.view("snow", 80, "pi");
  await vi.waitFor(() => expect(host.dataset.snowDepth).toBe("80"));
  scene.view("snow", 0, "pi");
  expect(host.dataset.snowDepth).toBe("0");
  expect(onSnowError).toHaveBeenLastCalledWith(false);
  scene.view("snow", null, "pi");
  expect(host.dataset.snowDepth).toBe("unavailable");
  let finish: (value: typeof mesh) => void;
  vi.mocked(generateSnowMesh).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  scene.view("snow", 100, "pi");
  scene.view("sensors", 100, "pi");
  finish!(mesh);
  await Promise.resolve();
  (host.querySelector("canvas") as HTMLCanvasElement).dispatchEvent(
    new Event("webglcontextlost"),
  );
  expect(onUnavailable).toHaveBeenCalledOnce();
  scene.dispose();
  expect(host.querySelector("canvas")).toBeNull();
});
