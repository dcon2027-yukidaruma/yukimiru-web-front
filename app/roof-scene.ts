import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { generateSnowMesh } from "../lib/roof-snow-wasm";
import { buildHouseModel, disposeModel, roofDimensions } from "./roof-model";

export type CameraAction =
  "left" | "right" | "up" | "down" | "closer" | "farther" | "reset";
export type RoofScene = {
  view: (depthCm: number | null) => void;
  camera: (action: CameraAction) => void;
  dispose: () => void;
};

export function mountRoofScene(
  host: HTMLElement,
  onSnowError: (failed: boolean) => void,
  onUnavailable: () => void,
): RoofScene {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 100);
  camera.position.set(13, 10.4, 16.4);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 2.5, 0);
  controls.enablePan = false;
  controls.enableDamping = false;
  controls.minDistance = 11;
  controls.maxDistance = 32;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI / 2.08;
  controls.update();
  controls.saveState();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6a8291, 2.25));
  const sunlight = new THREE.DirectionalLight(0xfff4de, 2.65);
  sunlight.position.set(-9, 13, 8);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(512, 512);
  Object.assign(sunlight.shadow.camera, {
    left: -9,
    right: 9,
    top: 9,
    bottom: -9,
    near: 0.5,
    far: 35,
  });
  sunlight.shadow.bias = -0.001;
  sunlight.shadow.normalBias = 0.025;
  scene.add(sunlight);
  const fill = new THREE.DirectionalLight(0xc3deff, 0.85);
  fill.position.set(8, 5, -11);
  scene.add(fill);

  const house = buildHouseModel();
  scene.add(house.group);
  const snowMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4faff,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });
  let snow: THREE.Mesh | null = null;
  host.dataset.snowDepth = "unavailable";
  let disposed = false;
  let generation = 0;
  let currentDepth: number | null = null;
  let snowRenderFailed = false;
  let shadowDirty = true;
  let pendingFrame: number | null = null;
  let width = 0;
  let height = 0;

  function requestRender() {
    if (disposed || pendingFrame !== null) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      render();
    });
  }

  function cancelRender() {
    if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
    pendingFrame = null;
  }

  function render() {
    if (disposed) return;
    // リサイズや雪面生成で即時描画する場合は、予約済みの視点変更もここで反映する。
    cancelRender();
    if (shadowDirty) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    shadowDirty = false;
  }

  function resize() {
    const nextWidth = Math.max(1, host.clientWidth);
    const nextHeight = Math.max(1, host.clientHeight);
    if (width === nextWidth && height === nextHeight) return;
    width = nextWidth;
    height = nextHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  controls.addEventListener("change", requestRender);
  renderer.domElement.addEventListener("webglcontextlost", onUnavailable);
  resize();

  function clearSnow() {
    if (!snow) return;
    scene.remove(snow);
    snow.geometry.dispose();
    snow = null;
    shadowDirty = true;
    requestRender();
  }

  async function updateSnow(depthCm: number, request: number) {
    try {
      const geometry = await generateSnowMesh({
        ...roofDimensions,
        depthMeters: depthCm / 100,
        resolution: 48,
      });
      if (disposed || request !== generation) return;
      const mesh = new THREE.BufferGeometry();
      mesh.setAttribute(
        "position",
        new THREE.BufferAttribute(geometry.positions, 3),
      );
      mesh.setAttribute(
        "normal",
        new THREE.BufferAttribute(geometry.normals, 3),
      );
      mesh.setIndex(new THREE.BufferAttribute(geometry.indices, 1));
      clearSnow();
      snow = new THREE.Mesh(mesh, snowMaterial);
      snow.castShadow = snow.receiveShadow = true;
      scene.add(snow);
      host.dataset.snowDepth = String(depthCm);
      shadowDirty = true;
      snowRenderFailed = false;
      onSnowError(false);
      render();
    } catch {
      if (disposed || request !== generation) return;
      clearSnow();
      host.dataset.snowDepth = "unavailable";
      snowRenderFailed = true;
      onSnowError(true);
    }
  }

  return {
    view(depthCm) {
      if (depthCm === currentDepth && !snowRenderFailed) return;
      currentDepth = depthCm;
      const request = ++generation;
      clearSnow();
      host.dataset.snowDepth = depthCm === 0 ? "0" : "unavailable";
      snowRenderFailed = false;
      onSnowError(false);
      if (depthCm !== null && depthCm > 0) void updateSnow(depthCm, request);
    },
    camera(action) {
      if (action === "reset") {
        controls.reset();
        return;
      }
      const offset = camera.position.clone().sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      switch (action) {
        case "left":
          spherical.theta -= Math.PI / 10;
          break;
        case "right":
          spherical.theta += Math.PI / 10;
          break;
        case "up":
          spherical.phi -= Math.PI / 12;
          break;
        case "down":
          spherical.phi += Math.PI / 12;
          break;
        case "closer":
          spherical.radius *= 0.86;
          break;
        case "farther":
          spherical.radius /= 0.86;
          break;
      }
      spherical.phi = THREE.MathUtils.clamp(
        spherical.phi,
        controls.minPolarAngle,
        controls.maxPolarAngle,
      );
      spherical.radius = THREE.MathUtils.clamp(
        spherical.radius,
        controls.minDistance,
        controls.maxDistance,
      );
      camera.position.copy(
        offset.setFromSpherical(spherical).add(controls.target),
      );
      controls.update();
    },
    dispose() {
      disposed = true;
      generation++;
      cancelRender();
      observer.disconnect();
      controls.removeEventListener("change", requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener(
        "webglcontextlost",
        onUnavailable,
      );
      clearSnow();
      snowMaterial.dispose();
      disposeModel(house.group);
      sunlight.shadow.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
