use three_d::*;

pub const HALF_WIDTH: f32 = 3.35;
pub const HALF_LENGTH: f32 = 4.25;
pub const RIDGE_HEIGHT: f32 = 5.8;
pub const EAVE_HEIGHT: f32 = 3.7;

#[derive(Clone, Copy)]
pub struct Surface {
    pub color: Srgba,
    pub roughness: f32,
    pub metallic: f32,
}

impl Surface {
    const fn new(r: u8, g: u8, b: u8, roughness: f32) -> Self {
        Self {
            color: Srgba::new(r, g, b, 255),
            roughness,
            metallic: 0.0,
        }
    }
}

pub const SNOW: Surface = Surface::new(244, 250, 255, 0.94);
const SURFACES: [Surface; 10] = [
    Surface::new(225, 216, 198, 0.88),
    Surface::new(68, 96, 113, 0.82),
    Surface::new(243, 238, 229, 0.8),
    Surface::new(52, 72, 88, 0.72),
    Surface {
        metallic: 0.15,
        ..Surface::new(143, 183, 203, 0.24)
    },
    Surface::new(148, 106, 77, 0.78),
    Surface::new(176, 190, 196, 0.95),
    Surface::new(224, 233, 235, 1.0),
    Surface::new(174, 191, 199, 0.88),
    Surface::new(104, 119, 129, 0.85),
];

#[derive(Clone, Copy)]
#[repr(usize)]
enum Finish {
    Siding,
    Roof,
    Trim,
    Frame,
    Glass,
    Wood,
    Concrete,
    Ground,
    Lining,
    Chimney,
}

#[derive(Default)]
struct Batch {
    positions: Vec<Vec3>,
    normals: Vec<Vec3>,
}

impl Batch {
    fn triangle(&mut self, a: Vec3, b: Vec3, c: Vec3) {
        let normal = (b - a).cross(c - a).normalize();
        self.positions.extend([a, b, c]);
        self.normals.extend([normal; 3]);
    }

    fn mesh(self) -> CpuMesh {
        CpuMesh {
            positions: Positions::F32(self.positions),
            normals: Some(self.normals),
            ..Default::default()
        }
    }
}

struct House {
    batches: [Batch; SURFACES.len()],
}

impl House {
    fn box_at(&mut self, finish: Finish, size: [f32; 3], center: [f32; 3]) {
        self.rotated_box(finish, size, center, 0.0);
    }

    fn rotated_box(
        &mut self,
        finish: Finish,
        [w, h, l]: [f32; 3],
        [x, y, z]: [f32; 3],
        angle: f32,
    ) {
        let transform = Mat4::from_translation(vec3(x, y, z))
            * Mat4::from_angle_z(radians(angle))
            * Mat4::from_nonuniform_scale(w / 2.0, h / 2.0, l / 2.0);
        let mut cube = CpuMesh::cube();
        cube.transform(transform).expect("positive box dimensions");
        let batch = &mut self.batches[finish as usize];
        batch.positions.extend(cube.positions.to_f32());
        batch
            .normals
            .extend(cube.normals.unwrap().into_iter().map(|n| n.normalize()));
    }

    fn gabled_body(&mut self) {
        let section = [
            (-3.0, 0.3),
            (3.0, 0.3),
            (3.0, 3.9),
            (0.0, 5.65),
            (-3.0, 3.9),
        ];
        let front = section.map(|(x, y)| vec3(x, y, 4.0));
        let back = section.map(|(x, y)| vec3(x, y, -4.0));
        let batch = &mut self.batches[Finish::Siding as usize];
        for i in 1..4 {
            batch.triangle(front[0], front[i], front[i + 1]);
            batch.triangle(back[0], back[i + 1], back[i]);
        }
        for i in 0..5 {
            let j = (i + 1) % 5;
            batch.triangle(front[i], back[i], front[j]);
            batch.triangle(front[j], back[i], back[j]);
        }
    }

    fn window(&mut self, [x, y, z]: [f32; 3], side: bool, width: f32, height: f32) {
        use Finish::*;
        if side {
            self.box_at(Frame, [0.14, height + 0.18, width + 0.18], [x, y, z]);
            self.box_at(Glass, [0.15, height, width], [x + x.signum() * 0.01, y, z]);
            self.box_at(Trim, [0.18, height, 0.075], [x + x.signum() * 0.025, y, z]);
            self.box_at(Trim, [0.18, 0.075, width], [x + x.signum() * 0.025, y, z]);
            self.box_at(
                Trim,
                [0.24, 0.1, width + 0.22],
                [x, y - height / 2.0 - 0.05, z],
            );
        } else {
            self.box_at(Frame, [width + 0.18, height + 0.18, 0.14], [x, y, z]);
            self.box_at(Glass, [width, height, 0.15], [x, y, z + z.signum() * 0.01]);
            self.box_at(Trim, [0.075, height, 0.18], [x, y, z + z.signum() * 0.025]);
            self.box_at(Trim, [width, 0.075, 0.18], [x, y, z + z.signum() * 0.025]);
            self.box_at(
                Trim,
                [width + 0.22, 0.1, 0.24],
                [x, y - height / 2.0 - 0.05, z],
            );
        }
    }
}

pub fn build_house() -> Vec<(CpuMesh, Surface)> {
    use Finish::*;
    let mut house = House {
        batches: Default::default(),
    };
    house.box_at(Lining, [10.3, 0.2, 12.2], [0.0, -0.2, 0.0]);
    house.box_at(Ground, [10.3, 0.12, 12.2], [0.0, -0.04, 0.0]);
    house.box_at(Concrete, [6.18, 0.25, 8.18], [0.0, 0.185, 0.0]);
    house.gabled_body();

    for row in 0..8 {
        let y = 0.63 + 0.43 * row as f32;
        for side in [-1.0, 1.0] {
            house.box_at(Trim, [6.02, 0.035, 0.035], [0.0, y, side * 4.01]);
            house.box_at(Trim, [0.035, 0.035, 8.02], [side * 3.01, y, 0.0]);
        }
    }
    for x in [-3.0, 3.0] {
        for z in [-4.0, 4.0] {
            house.box_at(Trim, [0.13, 3.55, 0.13], [x, 2.1, z]);
        }
    }

    let rise = RIDGE_HEIGHT - EAVE_HEIGHT;
    let slope = rise.atan2(HALF_WIDTH);
    let board_width = HALF_WIDTH.hypot(rise);
    let thickness = 0.18;
    for side in [-1.0, 1.0] {
        let x = side * (HALF_WIDTH / 2.0 - slope.sin() * thickness / 2.0);
        let y = (RIDGE_HEIGHT + EAVE_HEIGHT) / 2.0 - slope.cos() * thickness / 2.0;
        house.rotated_box(
            Roof,
            [board_width, thickness, HALF_LENGTH * 2.0],
            [x, y, 0.0],
            -side * slope,
        );
        house.box_at(
            Frame,
            [0.16, 0.15, HALF_LENGTH * 2.0],
            [side * HALF_WIDTH, EAVE_HEIGHT - 0.075, 0.0],
        );
        for z in [-HALF_LENGTH, HALF_LENGTH] {
            house.rotated_box(
                Trim,
                [board_width, 0.14, 0.12],
                [x, y - 0.02, z],
                -side * slope,
            );
        }
    }
    house.box_at(Chimney, [0.26, 0.74, 0.3], [-1.25, 5.18, -2.55]);
    house.box_at(Frame, [0.4, 0.09, 0.43], [-1.25, 5.59, -2.55]);

    let door_x = 0.08;
    house.box_at(Frame, [1.18, 2.25, 0.16], [door_x, 1.425, 4.02]);
    house.box_at(Wood, [1.02, 2.1, 0.19], [door_x, 1.425, 4.04]);
    house.box_at(Glass, [0.25, 0.8, 0.2], [door_x + 0.19, 1.85, 4.05]);
    house.box_at(Frame, [0.12, 0.08, 0.24], [door_x - 0.34, 1.34, 4.04]);
    house.box_at(Concrete, [1.6, 0.18, 0.76], [door_x, 0.11, 4.43]);
    house.box_at(Concrete, [1.35, 0.15, 0.5], [door_x, 0.25, 4.21]);
    for x in [-1.85, 1.85] {
        house.window([x, 1.75, 4.025], false, 1.15, 1.1);
    }
    house.window([0.0, 4.05, 4.025], false, 0.8, 0.85);
    for x in [-3.025, 3.025] {
        for z in [-2.7, 0.0, 2.7] {
            house.window([x, 2.0, z], true, 1.3, 1.1);
        }
    }
    for x in [-1.55, 1.55] {
        house.window([x, 2.05, -4.025], false, 1.3, 1.1);
    }

    house
        .batches
        .into_iter()
        .zip(SURFACES)
        .map(|(batch, surface)| (batch.mesh(), surface))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn house_has_both_roof_slopes_and_correct_bounds() {
        let house = build_house();
        assert_eq!(house.len(), SURFACES.len());
        assert_eq!(SNOW.color.a, 255);
        let positions: Vec<_> = house
            .iter()
            .flat_map(|(mesh, _)| mesh.positions.to_f32())
            .collect();
        assert!(positions.len() > 1000);
        assert!(positions
            .iter()
            .all(|v| v.x.abs() <= 5.151 && v.z.abs() <= 6.101));
        assert!(positions.iter().any(|v| v.y >= RIDGE_HEIGHT - 0.1));
        assert!(positions.iter().any(|v| v.x <= -5.149));
        assert!(positions.iter().any(|v| v.x >= 5.149));
        for (mesh, surface) in house {
            assert_eq!(surface.color.a, 255);
            assert!((0.0..=1.0).contains(&surface.roughness));
            assert!((0.0..=1.0).contains(&surface.metallic));
            assert_eq!(mesh.positions.len(), mesh.normals.as_ref().unwrap().len());
            assert!(mesh
                .normals
                .unwrap()
                .iter()
                .all(|n| (n.magnitude() - 1.0).abs() < 0.001));
        }
    }
}
