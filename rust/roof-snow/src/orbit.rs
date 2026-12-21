use std::collections::BTreeMap;
use std::f32::consts::PI;
use three_d::*;

pub const TARGET: Vec3 = Vec3::new(0.0, 2.5, 0.0);

#[derive(Clone, Copy, Debug, PartialEq)]
struct View {
    theta: f32,
    phi: f32,
    radius: f32,
}

impl Default for View {
    fn default() -> Self {
        let offset = vec3(13.0, 10.4, 16.4) - TARGET;
        let radius = offset.magnitude();
        Self {
            theta: offset.x.atan2(offset.z),
            phi: (offset.y / radius).acos(),
            radius,
        }
    }
}

#[derive(Default)]
pub struct Orbit {
    view: View,
    pointers: BTreeMap<i32, Vec2>,
}

impl Orbit {
    pub fn position(&self) -> Vec3 {
        let View { theta, phi, radius } = self.view;
        TARGET + vec3(phi.sin() * theta.sin(), phi.cos(), phi.sin() * theta.cos()) * radius
    }

    fn change(&mut self, theta: f32, phi: f32, zoom: f32) -> bool {
        let previous = self.view;
        self.view.theta += theta;
        self.view.phi = (self.view.phi + phi).clamp(0.22, PI / 2.08);
        self.view.radius = (self.view.radius * zoom).clamp(11.0, 32.0);
        previous != self.view
    }

    pub fn action(&mut self, action: &str) -> bool {
        match action {
            "left" => self.change(-PI / 10.0, 0.0, 1.0),
            "right" => self.change(PI / 10.0, 0.0, 1.0),
            "up" => self.change(0.0, -PI / 12.0, 1.0),
            "down" => self.change(0.0, PI / 12.0, 1.0),
            "closer" => self.change(0.0, 0.0, 0.86),
            "farther" => self.change(0.0, 0.0, 1.0 / 0.86),
            "reset" => {
                let previous = self.view;
                self.view = View::default();
                previous != self.view
            }
            _ => false,
        }
    }

    pub fn pointer_down(&mut self, id: i32, x: f32, y: f32) {
        self.pointers.insert(id, vec2(x, y));
    }

    pub fn pointer_up(&mut self, id: i32) {
        self.pointers.remove(&id);
    }

    fn pinch_distance(&self) -> f32 {
        let mut pointers = self.pointers.values();
        match (pointers.next(), pointers.next()) {
            (Some(a), Some(b)) => (*a - *b).magnitude(),
            _ => 0.0,
        }
    }

    pub fn pointer_move(&mut self, id: i32, x: f32, y: f32, height: f32) -> bool {
        let before = self.pinch_distance();
        let Some(point) = self.pointers.get_mut(&id) else {
            return false;
        };
        let next = vec2(x, y);
        let delta = next - *point;
        *point = next;
        match self.pointers.len() {
            1 if height > 0.0 => self.change(
                -2.0 * PI * delta.x / height,
                -2.0 * PI * delta.y / height,
                1.0,
            ),
            2 => {
                let after = self.pinch_distance();
                if before > 0.0 && after > 0.0 {
                    self.change(0.0, 0.0, before / after)
                } else {
                    false
                }
            }
            _ => false,
        }
    }

    pub fn wheel(&mut self, delta: f32, mode: u32) -> bool {
        let pixels = delta
            * match mode {
                1 => 16.0,
                2 => 100.0,
                _ => 1.0,
            };
        self.change(0.0, 0.0, (pixels * 0.002).exp())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camera_actions_rotate_zoom_clamp_and_reset() {
        let mut orbit = Orbit::default();
        let original = orbit.position();
        assert!((original - vec3(13.0, 10.4, 16.4)).magnitude() < 0.001);
        for action in ["left", "right", "up", "down", "closer", "farther"] {
            assert!(orbit.action(action));
        }
        for _ in 0..100 {
            orbit.action("closer");
            orbit.action("up");
        }
        assert_eq!(orbit.view.radius, 11.0);
        assert_eq!(orbit.view.phi, 0.22);
        for _ in 0..100 {
            orbit.action("farther");
            orbit.action("down");
        }
        assert_eq!(orbit.view.radius, 32.0);
        assert_eq!(orbit.view.phi, PI / 2.08);
        assert!(orbit.action("reset"));
        assert_eq!(orbit.position(), original);
        assert!(!orbit.action("reset"));
    }

    #[test]
    fn drag_and_pinch_update_the_same_camera_and_cancel_cleanly() {
        let mut orbit = Orbit::default();
        assert!(!orbit.pointer_move(1, 0.0, 0.0, 400.0));
        orbit.pointer_down(1, 10.0, 10.0);
        assert!(orbit.pointer_move(1, 30.0, 10.0, 400.0));
        let initial_radius = orbit.view.radius;
        orbit.pointer_down(2, 130.0, 10.0);
        assert!(orbit.pointer_move(2, 180.0, 10.0, 400.0));
        assert!(orbit.view.radius < initial_radius);
        orbit.pointer_up(2);
        orbit.pointer_up(1);
        assert!(!orbit.pointer_move(1, 0.0, 0.0, 400.0));
        assert!(orbit.wheel(100.0, 0));
        assert!(orbit.wheel(-1.0, 1));
    }
}
