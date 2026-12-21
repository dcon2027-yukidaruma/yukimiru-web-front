//! Deterministic illustrative snow mesh on a generic gable roof.
//! No sensor readings or inferred field measurements are processed here.

#[derive(Clone, Copy, Debug)]
struct Roof {
    depth: f32,
    half_width: f32,
    half_length: f32,
    ridge_height: f32,
    eave_height: f32,
    resolution: u32,
}

#[derive(Default)]
struct Mesh {
    positions: Vec<f32>,
    normals: Vec<f32>,
    indices: Vec<u32>,
}

impl Roof {
    fn is_valid(self) -> bool {
        self.depth.is_finite()
            && (0.0..=4.0).contains(&self.depth)
            && self.half_width.is_finite()
            && (0.25..=100.0).contains(&self.half_width)
            && self.half_length.is_finite()
            && (0.25..=100.0).contains(&self.half_length)
            && self.ridge_height.is_finite()
            && self.eave_height.is_finite()
            && (-100.0..=100.0).contains(&self.eave_height)
            && (self.eave_height..=100.0).contains(&self.ridge_height)
            && (4..=128).contains(&self.resolution)
            && self.resolution.is_multiple_of(2)
    }

    fn base_height(self, x: f32) -> f32 {
        self.ridge_height - (self.ridge_height - self.eave_height) * x.abs() / self.half_width
    }

    fn top_height(self, x: f32, z: f32) -> f32 {
        let nx = x / self.half_width;
        let nz = z / self.half_length;
        // Taper the illustrated snow toward each outside edge, preserving a
        // visible thickness at the eaves. Smooth, low-amplitude drifts keep the
        // demonstration model deterministic and bounded by its input depth.
        let sx = smooth_step((1.0 - nx.abs()) / 0.18);
        let sz = smooth_step((1.0 - nz.abs()) / 0.18);
        let drift =
            (0.90 + 0.055 * (nx * 2.1 + nz * 4.2).sin() + 0.045 * (nz * 5.4 - nx * 3.2).cos())
                .clamp(0.8, 1.0);
        self.base_height(x) + self.depth * (0.32 + 0.68 * sx * sz) * drift
    }

    fn top_normal(self, x: f32, z: f32, x_min: f32, x_max: f32) -> [f32; 3] {
        // Estimate each slope independently so the ridge remains an intentional
        // crease rather than averaging normals across opposite slopes.
        let dx = self.half_width * 0.001;
        let dz = self.half_length * 0.001;
        let left = (x - dx).max(x_min);
        let right = (x + dx).min(x_max);
        let back = (z - dz).max(-self.half_length);
        let front = (z + dz).min(self.half_length);
        let gx = (self.top_height(right, z) - self.top_height(left, z)) / (right - left);
        let gz = (self.top_height(x, front) - self.top_height(x, back)) / (front - back);
        let length = (gx * gx + 1.0 + gz * gz).sqrt();
        [-gx / length, 1.0 / length, -gz / length]
    }
}

fn smooth_step(value: f32) -> f32 {
    let t = value.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Mesh {
    fn vertex(&mut self, position: [f32; 3], normal: [f32; 3]) -> u32 {
        let index = (self.positions.len() / 3) as u32;
        self.positions.extend(position);
        self.normals.extend(normal);
        index
    }

    fn add_slope(&mut self, roof: Roof, x_min: f32, x_max: f32) {
        let columns = roof.resolution / 2;
        let rows = roof.resolution;
        let offset = (self.positions.len() / 3) as u32;
        let row_width = columns + 1;
        for row in 0..=rows {
            let z = -roof.half_length + 2.0 * roof.half_length * row as f32 / rows as f32;
            for col in 0..=columns {
                let x = x_min + (x_max - x_min) * col as f32 / columns as f32;
                self.vertex(
                    [x, roof.top_height(x, z), z],
                    roof.top_normal(x, z, x_min, x_max),
                );
            }
        }
        for row in 0..rows {
            for col in 0..columns {
                let a = offset + row * row_width + col;
                let b = a + 1;
                let c = a + row_width;
                let d = c + 1;
                // z crossed with x points upward.
                self.indices.extend([a, c, b, b, c, d]);
            }
        }
    }

    fn add_side(&mut self, roof: Roof, a: [f32; 2], b: [f32; 2], normal: [f32; 3], reverse: bool) {
        let [ax, az] = a;
        let [bx, bz] = b;
        let offset = self.vertex([ax, roof.base_height(ax), az], normal);
        self.vertex([ax, roof.top_height(ax, az), az], normal);
        self.vertex([bx, roof.base_height(bx), bz], normal);
        self.vertex([bx, roof.top_height(bx, bz), bz], normal);
        if reverse {
            self.indices.extend([
                offset,
                offset + 2,
                offset + 1,
                offset + 2,
                offset + 3,
                offset + 1,
            ]);
        } else {
            self.indices.extend([
                offset,
                offset + 1,
                offset + 2,
                offset + 2,
                offset + 1,
                offset + 3,
            ]);
        }
    }

    fn add_perimeter(&mut self, roof: Roof) {
        for step in 0..roof.resolution {
            let t0 = step as f32 / roof.resolution as f32;
            let t1 = (step + 1) as f32 / roof.resolution as f32;
            let z0 = -roof.half_length + 2.0 * roof.half_length * t0;
            let z1 = -roof.half_length + 2.0 * roof.half_length * t1;
            let x0 = -roof.half_width + 2.0 * roof.half_width * t0;
            let x1 = -roof.half_width + 2.0 * roof.half_width * t1;
            // The existing roof forms the underside; the mesh includes all
            // outward-facing perimeter surfaces so its thickness is visible.
            self.add_side(
                roof,
                [roof.half_width, z0],
                [roof.half_width, z1],
                [1.0, 0.0, 0.0],
                false,
            );
            self.add_side(
                roof,
                [-roof.half_width, z0],
                [-roof.half_width, z1],
                [-1.0, 0.0, 0.0],
                true,
            );
            self.add_side(
                roof,
                [x0, roof.half_length],
                [x1, roof.half_length],
                [0.0, 0.0, 1.0],
                true,
            );
            self.add_side(
                roof,
                [x0, -roof.half_length],
                [x1, -roof.half_length],
                [0.0, 0.0, -1.0],
                false,
            );
        }
    }
}

fn build_mesh(roof: Roof) -> Option<Mesh> {
    if !roof.is_valid() {
        return None;
    }
    let mut mesh = Mesh::default();
    if roof.depth > 0.0 {
        mesh.add_slope(roof, -roof.half_width, 0.0);
        mesh.add_slope(roof, 0.0, roof.half_width);
        mesh.add_perimeter(roof);
    }
    Some(mesh)
}

// The browser copies the typed arrays immediately after a synchronous call to
// generate_mesh. Their pointers stay valid until the next mesh generation.
thread_local! {
    static OUTPUT: std::cell::RefCell<Mesh> = std::cell::RefCell::new(Mesh::default());
}

#[no_mangle]
pub extern "C" fn generate_mesh(
    depth: f32,
    half_width: f32,
    half_length: f32,
    ridge_height: f32,
    eave_height: f32,
    resolution: u32,
) -> u32 {
    let roof = Roof {
        depth,
        half_width,
        half_length,
        ridge_height,
        eave_height,
        resolution,
    };
    OUTPUT.with(|output| match build_mesh(roof) {
        Some(mesh) => {
            *output.borrow_mut() = mesh;
            1
        }
        None => {
            *output.borrow_mut() = Mesh::default();
            0
        }
    })
}

#[no_mangle]
pub extern "C" fn positions_ptr() -> *const f32 {
    OUTPUT.with(|output| output.borrow().positions.as_ptr())
}

#[no_mangle]
pub extern "C" fn normals_ptr() -> *const f32 {
    OUTPUT.with(|output| output.borrow().normals.as_ptr())
}

#[no_mangle]
pub extern "C" fn position_count() -> usize {
    OUTPUT.with(|output| output.borrow().positions.len())
}

#[no_mangle]
pub extern "C" fn indices_ptr() -> *const u32 {
    OUTPUT.with(|output| output.borrow().indices.as_ptr())
}

#[no_mangle]
pub extern "C" fn index_count() -> usize {
    OUTPUT.with(|output| output.borrow().indices.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOF: Roof = Roof {
        depth: 0.8,
        half_width: 3.35,
        half_length: 4.25,
        ridge_height: 5.8,
        eave_height: 3.7,
        resolution: 32,
    };

    #[test]
    fn zero_depth_and_invalid_inputs() {
        let empty = build_mesh(Roof { depth: 0.0, ..ROOF }).unwrap();
        assert!(empty.positions.is_empty() && empty.normals.is_empty() && empty.indices.is_empty());
        for invalid in [
            Roof {
                depth: f32::NAN,
                ..ROOF
            },
            Roof {
                depth: -0.1,
                ..ROOF
            },
            Roof {
                depth: 4.01,
                ..ROOF
            },
            Roof {
                half_width: 0.0,
                ..ROOF
            },
            Roof {
                half_length: f32::INFINITY,
                ..ROOF
            },
            Roof {
                ridge_height: 3.0,
                ..ROOF
            },
            Roof {
                eave_height: f32::NAN,
                ..ROOF
            },
            Roof {
                resolution: 3,
                ..ROOF
            },
            Roof {
                resolution: 65,
                ..ROOF
            },
            Roof {
                resolution: 130,
                ..ROOF
            },
        ] {
            assert!(build_mesh(invalid).is_none());
        }
    }

    #[test]
    fn mesh_is_bounded_deterministic_and_indices_are_valid() {
        let mesh = build_mesh(ROOF).unwrap();
        let repeat = build_mesh(ROOF).unwrap();
        assert_eq!(mesh.positions, repeat.positions);
        assert_eq!(mesh.normals, repeat.normals);
        assert_eq!(mesh.indices, repeat.indices);
        let resolution = ROOF.resolution as usize;
        let top_vertices = 2 * (resolution / 2 + 1) * (resolution + 1);
        let perimeter_vertices = 4 * resolution * 4;
        assert_eq!(
            mesh.positions.len(),
            3 * (top_vertices + perimeter_vertices)
        );
        assert_eq!(mesh.normals.len(), mesh.positions.len());
        assert_eq!(
            mesh.indices.len(),
            6 * (resolution * resolution + 4 * resolution)
        );
        assert!(mesh
            .indices
            .iter()
            .all(|&index| (index as usize) < mesh.positions.len() / 3));
        for vertex in mesh.positions.chunks_exact(3) {
            let [x, y, z] = [vertex[0], vertex[1], vertex[2]];
            assert!(x.abs() <= ROOF.half_width + 0.0001);
            assert!(z.abs() <= ROOF.half_length + 0.0001);
            assert!(y >= ROOF.base_height(x) - 0.0001);
            assert!(y <= ROOF.base_height(x) + ROOF.depth + 0.0001);
        }
        for normal in mesh.normals.chunks_exact(3) {
            let magnitude = normal.iter().map(|v| v * v).sum::<f32>().sqrt();
            assert!((magnitude - 1.0).abs() < 0.001);
        }
    }

    #[test]
    fn every_triangle_faces_its_assigned_normals() {
        let mesh = build_mesh(ROOF).unwrap();
        for triangle in mesh.indices.chunks_exact(3) {
            let v = |index: u32| {
                let pos = index as usize * 3;
                &mesh.positions[pos..pos + 3]
            };
            let a = v(triangle[0]);
            let b = v(triangle[1]);
            let c = v(triangle[2]);
            let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            let cross = [
                ab[1] * ac[2] - ab[2] * ac[1],
                ab[2] * ac[0] - ab[0] * ac[2],
                ab[0] * ac[1] - ab[1] * ac[0],
            ];
            let pos = triangle[0] as usize * 3;
            let normal = &mesh.normals[pos..pos + 3];
            let dot = cross.iter().zip(normal).map(|(a, b)| a * b).sum::<f32>();
            assert!(dot > 0.0);
        }
    }
}
