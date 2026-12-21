use super::{build_mesh, house, orbit, Roof};
use js_sys::{Object, Reflect};
use std::sync::Arc;
use three_d::*;
use wasm_bindgen::{prelude::*, JsCast};
use web_sys::{HtmlCanvasElement, WebGl2RenderingContext};

type Model = Gm<Mesh, PhysicalMaterial>;

fn make_model(context: &Context, mesh: &CpuMesh, surface: house::Surface) -> Model {
    Gm::new(
        Mesh::new(context, mesh),
        PhysicalMaterial {
            albedo: surface.color,
            roughness: surface.roughness,
            metallic: surface.metallic,
            ..Default::default()
        },
    )
}

fn error(value: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&value.to_string())
}

#[wasm_bindgen]
pub struct RoofRenderer {
    context: Context,
    canvas: HtmlCanvasElement,
    house: Vec<Model>,
    snow: Option<Model>,
    orbit: orbit::Orbit,
    sunlight: DirectionalLight,
    fill: DirectionalLight,
    ambient: AmbientLight,
    depth: Option<f32>,
    shadow_dirty: bool,
}

#[wasm_bindgen]
impl RoofRenderer {
    #[wasm_bindgen(constructor)]
    pub fn new(canvas: HtmlCanvasElement) -> Result<RoofRenderer, JsValue> {
        let options = Object::new();
        Reflect::set(&options, &"alpha".into(), &true.into())?;
        Reflect::set(&options, &"antialias".into(), &true.into())?;
        Reflect::set(&options, &"powerPreference".into(), &"low-power".into())?;
        let gl = canvas
            .get_context_with_context_options("webgl2", &options)?
            .ok_or_else(|| JsValue::from_str("WebGL2 unavailable"))?
            .dyn_into::<WebGl2RenderingContext>()?;
        // three-d requires Arc for its graphics context, including single-threaded WebGL.
        #[allow(clippy::arc_with_non_send_sync)]
        let context = Context::from_gl_context(Arc::new(context::Context::from_webgl2_context(gl)))
            .map_err(error)?;
        let house = house::build_house()
            .into_iter()
            .map(|(mesh, surface)| make_model(&context, &mesh, surface))
            .collect();
        let sunlight = DirectionalLight::new(
            &context,
            1.3,
            Srgba::new(255, 244, 222, 255),
            vec3(9.0, -13.0, -8.0),
        );
        let fill = DirectionalLight::new(
            &context,
            0.45,
            Srgba::new(195, 222, 255, 255),
            vec3(-8.0, -5.0, 11.0),
        );
        let ambient = AmbientLight::new(&context, 0.55, Srgba::new(235, 244, 255, 255));
        Ok(Self {
            context,
            canvas,
            house,
            snow: None,
            orbit: orbit::Orbit::default(),
            sunlight,
            fill,
            ambient,
            depth: None,
            shadow_dirty: true,
        })
    }

    pub fn resize(&mut self, width: u32, height: u32) -> bool {
        let width = width.max(1);
        let height = height.max(1);
        if self.canvas.width() == width && self.canvas.height() == height {
            return false;
        }
        self.canvas.set_width(width);
        self.canvas.set_height(height);
        true
    }

    pub fn set_depth(&mut self, depth: Option<f32>) -> Result<bool, JsValue> {
        if self.depth == depth {
            return Ok(false);
        }
        let had_snow = self.snow.take().is_some();
        self.depth = None;
        self.shadow_dirty |= had_snow;
        if let Some(cm) = depth {
            let mesh = build_mesh(Roof {
                depth: cm / 100.0,
                half_width: house::HALF_WIDTH,
                half_length: house::HALF_LENGTH,
                ridge_height: house::RIDGE_HEIGHT,
                eave_height: house::EAVE_HEIGHT,
                resolution: 48,
            })
            .ok_or_else(|| JsValue::from_str("Invalid snow depth"))?;
            if cm > 0.0 {
                let cpu = CpuMesh {
                    positions: Positions::F32(
                        mesh.positions
                            .chunks_exact(3)
                            .map(|p| vec3(p[0], p[1], p[2]))
                            .collect(),
                    ),
                    normals: Some(
                        mesh.normals
                            .chunks_exact(3)
                            .map(|n| vec3(n[0], n[1], n[2]))
                            .collect(),
                    ),
                    indices: Indices::U32(mesh.indices),
                    ..Default::default()
                };
                self.snow = Some(make_model(&self.context, &cpu, house::SNOW));
                self.shadow_dirty = true;
            }
        }
        self.depth = depth;
        Ok(had_snow || self.snow.is_some())
    }

    pub fn camera(&mut self, action: &str) -> bool {
        self.orbit.action(action)
    }

    pub fn pointer_down(&mut self, id: i32, x: f32, y: f32) {
        self.orbit.pointer_down(id, x, y);
    }

    pub fn pointer_move(&mut self, id: i32, x: f32, y: f32, height: f32) -> bool {
        self.orbit.pointer_move(id, x, y, height)
    }

    pub fn pointer_up(&mut self, id: i32) {
        self.orbit.pointer_up(id);
    }

    pub fn wheel(&mut self, delta: f32, mode: u32) -> bool {
        self.orbit.wheel(delta, mode)
    }

    pub fn draw(&mut self) -> Result<(), JsValue> {
        let width = self.canvas.width();
        let height = self.canvas.height();
        let camera = Camera::new_perspective(
            Viewport::new_at_origo(width, height),
            self.orbit.position(),
            orbit::TARGET,
            vec3(0.0, 1.0, 0.0),
            degrees(37.0),
            0.1,
            100.0,
        );
        if self.shadow_dirty {
            self.sunlight
                .generate_shadow_map(512, self.house.iter().chain(self.snow.iter()))
                .map_err(error)?;
            self.shadow_dirty = false;
        }
        RenderTarget::screen(&self.context, width, height)
            .clear(ClearState::color_and_depth(0.0, 0.0, 0.0, 0.0, 1.0))
            .render(
                &camera,
                self.house.iter().chain(self.snow.iter()),
                &[&self.ambient, &self.sunlight, &self.fill],
            );
        Ok(())
    }
}

impl Drop for RoofRenderer {
    fn drop(&mut self) {
        // Cached programs hold a clone of the context. Break that cycle before
        // the remaining meshes, textures and context are dropped.
        if let Ok(mut programs) = self.context.programs.try_write() {
            programs.clear();
        }
    }
}
