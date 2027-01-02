//! The body of a vehicle that falls, and how it lands on the ground. It meets nothing else.
//! `docs/tech/vehicle.md` explains it.

use bh_fea::Vec2;

use crate::build::GRAVITY;
use crate::land::{Land, dot};

// PLACEHOLDER: the numbers below are by eye, for both of the looks that the app has.

/// How far the body reaches past its outermost axles, in metres.
const OVERHANG: f64 = 0.9;
/// How high its ends are above the lowest points of the wheels, in metres.
const CLEARANCE: f64 = 0.4;
/// How far a corner sinks into the ground under the whole weight, in metres.
const SINK: f64 = 0.05;
/// Share of the friction at which it would only just not bounce.
const DAMPING: f64 = 1.0;
/// How hard the ground holds it back along itself, as a share of how hard it presses.
const GRIP: f64 = 0.7;
/// A wheel counts as over nothing once it has pressed on nothing for this long, in seconds. A hop after
/// a bump is shorter.
const HOP: f64 = 0.3;

/// Where a stiff body is, and how it moves.
pub(crate) struct Pose {
    pub position: Vec2,
    /// Radians, anticlockwise.
    pub angle: f64,
    pub velocity: Vec2,
    pub spin: f64,
    pub mass: f64,
    /// Resistance to turning about its centre, in kg·m².
    pub inertia: f64,
}

/// What the ground does to a body at one moment.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Landed {
    /// Newtons.
    pub push: Vec2,
    /// Newton metres about its centre, anticlockwise.
    pub turn: f64,
}

pub(crate) struct Body {
    corners: Vec<Corner>,
    /// For how long the rear and the front wheel have pressed on nothing, in seconds.
    hanging: [f64; 2],
}

struct Corner {
    /// From the centre of mass, along the vehicle and up from it.
    at: Vec2,
    /// The outermost wheel that carries it: 0 is the rear. `None` for the roof.
    wheel: Option<usize>,
    /// How deep it has been in the ground ever since it hung free, such as when it tipped over on a bank.
    sunk: Option<f64>,
}

impl Body {
    /// `rear` and `front` are the outermost axles, in metres ahead of the centre of mass, which is
    /// `height` above the road.
    pub fn new([rear, front]: [f64; 2], height: f64) -> Self {
        let corner = |x, y, wheel| Corner {
            at: [x, y],
            wheel,
            sunk: None,
        };
        let [tail, nose] = [rear - OVERHANG, front + OVERHANG];
        Self {
            corners: vec![
                corner(rear, -height, Some(0)),
                corner(front, -height, Some(1)),
                corner(tail, CLEARANCE - height, Some(0)),
                corner(nose, CLEARANCE - height, Some(1)),
                corner(tail, height, None),
                corner(nose, height, None),
            ],
            hanging: [0.0; 2],
        }
    }

    /// Takes note of whether the rear and the front wheel press on anything, and whether wheels are of any
    /// use the way it leans.
    pub fn stand(&mut self, presses: [bool; 2], has_tipped: bool, duration: f64) {
        for (hanging, presses) in self.hanging.iter_mut().zip(presses) {
            *hanging = match (presses, has_tipped) {
                (true, _) => 0.0,
                (false, true) => HOP,
                (false, false) => *hanging + duration,
            };
        }
    }

    /// Whether any part of it may meet the ground.
    pub fn falls(&self) -> bool {
        self.hanging.iter().any(|&time| time >= HOP)
    }

    /// What the ground does to it, or `None` where it does not touch.
    pub fn land(&mut self, pose: &Pose, land: &Land) -> Option<Landed> {
        let falls = self.falls();
        let (sin, cos) = pose.angle.sin_cos();
        let mut all: Option<Landed> = None;
        for corner in &mut self.corners {
            if !(corner.wheel).map_or(falls, |wheel| self.hanging[wheel] >= HOP) {
                corner.sunk = None;
                continue;
            }
            let [x, y] = corner.at;
            let arm = [x * cos - y * sin, x * sin + y * cos];
            let at = [0, 1].map(|c| pose.position[c] + arm[c]);
            let spot = land.under(at);
            let depth = spot.as_ref().map_or(0.0, |spot| spot.depth);
            let sunk = corner.sunk.map_or(depth, |sunk| sunk.min(depth));
            corner.sunk = Some(sunk);
            let Some(spot) = spot.filter(|_| depth > sunk) else {
                continue;
            };
            // What a push in this direction has to move, as if it were all at the corner.
            let normal = spot.normal;
            let lever = arm[0] * normal[1] - arm[1] * normal[0];
            let mass = pose.mass / (1.0 + lever * lever * pose.mass / pose.inertia);
            let stiffness = mass * GRAVITY / SINK;
            let damping = 2.0 * DAMPING * (stiffness * mass).sqrt();
            let velocity = [
                pose.velocity[0] - pose.spin * arm[1],
                pose.velocity[1] + pose.spin * arm[0],
            ];
            let pressing = stiffness * (depth - sunk) - damping * dot(velocity, normal);
            if pressing <= 0.0 {
                continue;
            }
            let along = [normal[1], -normal[0]];
            let most = GRIP * pressing;
            let drag = (-damping * dot(velocity, along)).clamp(-most, most);
            let push = [0, 1].map(|c| pressing * normal[c] + drag * along[c]);
            let landed = all.get_or_insert_default();
            landed.push = [0, 1].map(|c| landed.push[c] + push[c]);
            landed.turn += arm[0] * push[1] - arm[1] * push[0];
        }
        all
    }
}
