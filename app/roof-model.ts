import * as THREE from "three";

export const roofDimensions = {
  roofHalfWidth: 3.35,
  roofHalfLength: 4.25,
  ridgeHeight: 5.8,
  eaveHeight: 3.7,
};

/** An original general-house model. The approximately 32° roof is inspired by the prototype. */
export function buildHouseModel() {
  const group = new THREE.Group();
  const siding = new THREE.MeshStandardMaterial({
    color: 0xe1d8c6,
    roughness: 0.88,
  });
  const roof = new THREE.MeshStandardMaterial({
    color: 0x446071,
    roughness: 0.82,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0xf3eee5,
    roughness: 0.8,
  });
  const frame = new THREE.MeshStandardMaterial({
    color: 0x344858,
    roughness: 0.72,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x8fb7cb,
    roughness: 0.24,
    metalness: 0.15,
  });
  const wood = new THREE.MeshStandardMaterial({
    color: 0x946a4d,
    roughness: 0.78,
  });
  const concrete = new THREE.MeshStandardMaterial({
    color: 0xb0bec4,
    roughness: 0.95,
  });
  const ground = new THREE.MeshStandardMaterial({
    color: 0xe0e9eb,
    roughness: 1,
  });
  const lining = new THREE.MeshStandardMaterial({
    color: 0xaebfc7,
    roughness: 0.88,
  });
  const chimney = new THREE.MeshStandardMaterial({
    color: 0x687781,
    roughness: 0.85,
  });

  function box(
    material: THREE.Material,
    width: number,
    height: number,
    length: number,
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, length),
      material,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // House sits on a shallow architectural model base, with a visible foundation.
  box(lining, 10.3, 0.2, 12.2, 0, -0.2, 0);
  box(ground, 10.3, 0.12, 12.2, 0, -0.04, 0);
  box(concrete, 6.18, 0.25, 8.18, 0, 0.185, 0);

  // Gabled cross-section extruded along the ridge.
  const section = new THREE.Shape();
  section.moveTo(-3, 0.3);
  section.lineTo(3, 0.3);
  section.lineTo(3, 3.9);
  section.lineTo(0, 5.65);
  section.lineTo(-3, 3.9);
  section.closePath();
  const body = new THREE.Mesh(
    new THREE.ExtrudeGeometry(section, { depth: 8, bevelEnabled: false }),
    siding,
  );
  body.position.z = -4;
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  // Subtle siding joints; trim at the front/rear and long side walls.
  for (let y = 0.63; y < 3.75; y += 0.43) {
    box(trim, 6.02, 0.035, 0.035, 0, y, 4.01);
    box(trim, 6.02, 0.035, 0.035, 0, y, -4.01);
    box(trim, 0.035, 0.035, 8.02, 3.01, y, 0);
    box(trim, 0.035, 0.035, 8.02, -3.01, y, 0);
  }
  for (const x of [-3, 3]) {
    for (const z of [-4, 4]) box(trim, 0.13, 3.55, 0.13, x, 2.1, z);
  }

  // Roof boards follow the same coordinates as the Rust-generated snow mesh.
  const { roofHalfWidth, roofHalfLength, ridgeHeight, eaveHeight } =
    roofDimensions;
  const rise = ridgeHeight - eaveHeight;
  const slope = Math.atan2(rise, roofHalfWidth);
  const boardWidth = Math.hypot(roofHalfWidth, rise);
  const thickness = 0.18;
  for (const side of [-1, 1]) {
    const x = side * (roofHalfWidth / 2 - (Math.sin(slope) * thickness) / 2);
    const y =
      (ridgeHeight + eaveHeight) / 2 - (Math.cos(slope) * thickness) / 2;
    const plane = box(roof, boardWidth, thickness, roofHalfLength * 2, x, y, 0);
    plane.rotation.z = -side * slope;
    box(
      frame,
      0.16,
      0.15,
      roofHalfLength * 2,
      side * roofHalfWidth,
      eaveHeight - 0.075,
      0,
    );
    for (const z of [-roofHalfLength, roofHalfLength]) {
      const fascia = box(trim, boardWidth, 0.14, 0.12, x, y - 0.02, z);
      fascia.rotation.z = -side * slope;
    }
  }
  // A small metal vent stack on the rear half, clear of the front view.
  box(chimney, 0.26, 0.74, 0.3, -1.25, 5.18, -2.55);
  box(frame, 0.4, 0.09, 0.43, -1.25, 5.59, -2.55);

  function window(
    x: number,
    y: number,
    z: number,
    side: boolean,
    width = 1.3,
    height = 1.1,
  ) {
    if (side) {
      box(frame, 0.14, height + 0.18, width + 0.18, x, y, z);
      box(glass, 0.15, height, width, x + Math.sign(x) * 0.01, y, z);
      box(trim, 0.18, height, 0.075, x + Math.sign(x) * 0.025, y, z);
      box(trim, 0.18, 0.075, width, x + Math.sign(x) * 0.025, y, z);
      box(trim, 0.24, 0.1, width + 0.22, x, y - height / 2 - 0.05, z);
    } else {
      box(frame, width + 0.18, height + 0.18, 0.14, x, y, z);
      box(glass, width, height, 0.15, x, y, z + Math.sign(z) * 0.01);
      box(trim, 0.075, height, 0.18, x, y, z + Math.sign(z) * 0.025);
      box(trim, width, 0.075, 0.18, x, y, z + Math.sign(z) * 0.025);
      box(trim, width + 0.22, 0.1, 0.24, x, y - height / 2 - 0.05, z);
    }
  }
  // Front entrance and upstairs windows, plus symmetric side and rear windows.
  const doorX = 0.08;
  box(frame, 1.18, 2.25, 0.16, doorX, 1.425, 4.02);
  box(wood, 1.02, 2.1, 0.19, doorX, 1.425, 4.04);
  box(glass, 0.25, 0.8, 0.2, doorX + 0.19, 1.85, 4.05);
  box(frame, 0.12, 0.08, 0.24, doorX - 0.34, 1.34, 4.04);
  box(concrete, 1.6, 0.18, 0.76, doorX, 0.11, 4.43);
  box(concrete, 1.35, 0.15, 0.5, doorX, 0.25, 4.21);
  for (const x of [-1.85, 1.85]) window(x, 1.75, 4.025, false, 1.15);
  window(0, 4.05, 4.025, false, 0.8, 0.85);
  for (const x of [-3.025, 3.025]) {
    for (const z of [-2.7, 0, 2.7]) window(x, 2.0, z, true);
  }
  for (const x of [-1.55, 1.55]) window(x, 2.05, -4.025, false);

  return { group, shellMaterials: [siding, roof, trim], baseMaterial: ground };
}

export function disposeModel(group: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      materials.add(material);
    }
  });
  for (const material of materials) material.dispose();
}
