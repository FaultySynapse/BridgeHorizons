//! A vehicle that drives over a structure while it moves. `docs/tech/vehicle.md` explains it.

use bh_fea::{Motion, Vec2};
use bh_model::{Progress, Route, Vehicle};

use crate::body::{Body, Pose};
use crate::build::GRAVITY;
use crate::land::Land;
use crate::ramps::On;
use crate::road::FACE;
use crate::surface::{CLIMB, Ground, Surface, Ways};
use crate::test_run::{Force, LoadCase};

// PLACEHOLDER: the numbers below are plausible for a truck, not tuned. Some may belong to the
// vehicle or the scenario.

/// How far its weight presses the suspension down, in metres. It bounces 1.6 times a second.
const SAG: f64 = 0.1;
/// Share of the friction at which a bounce would only just not swing back. More than most trucks
/// have, so that it does not flip over where the road bends up sharply.
const DAMPING: f64 = 0.6;
/// The most a wheel can press, as a multiple of what it carries on level road.
const HARDEST: f64 = 3.0;
/// Grip of the wheels, as a share of how hard they press.
const GRIP: f64 = 0.9;
/// How fast a wheel gets up a step: metres for each metre driven, and the least in m/s.
const CLIMB_SLOPE: f64 = 0.5;
const CLIMB_SPEED: f64 = 0.5;
/// The hardest its engine or brakes push it, in m/s², and how soon it corrects its speed
/// when it is too slow or too fast, in seconds.
const PUSH: f64 = 3.0;
const SPEED_UP: f64 = 1.0;
const SLOW_DOWN: f64 = 0.3;
/// How far the fixed road reaches past the ends of the route, in metres. The ground beside it gives
/// way a little under a wheel, which would open a gap.
const LIP: f64 = 0.1;
/// How far it stops before a wall, from its front axle, in metres.
const BUMPER: f64 = 1.0;
/// Share of its brakes that it plans to use for that.
const CALM: f64 = 0.8;
/// How fast it lets a bend or step in the road throw a wheel up, in m/s, and the least speed it slows
/// to for one. Much faster and a truck flips over where a steep member leaves the bank.
const THROW: f64 = 1.5;
const CRAWL: f64 = 1.5;
/// The highest edge that a wheel gets back onto after it has dropped into a hole, in metres. About
/// what the size of a wheel lets it roll over.
const CATCH: f64 = 0.3;
/// Road further below a wheel than this does not count as the bottom of a hop, in metres.
const DEEP: f64 = 3.0;
/// Wheels no longer reach the ground once it leans over further than this. Cosine of the angle.
const TIPPED: f64 = 0.4;

/// A vehicle slower than this has stopped, in m/s.
const STOPPED: f64 = 0.05;

/// Where a vehicle is at one moment.
#[derive(Debug, Clone, PartialEq)]
pub struct VehicleState {
    /// Its centre of mass.
    pub position: Vec2,
    /// Radians, anticlockwise. Positive with its nose up.
    pub angle: f64,
    /// m/s, of its centre of mass.
    pub velocity: Vec2,
    /// One for each axle, in the vehicle's order.
    pub wheels: Vec<Wheel>,
    pub driving: Driving,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wheel {
    /// The lowest point of the wheel, where it touches when it does.
    pub bottom: Vec2,
    /// How far the surface there has moved from where it was built. Zero where there is none. A
    /// view that enlarges movement can use it to keep the wheel on the surface.
    pub shift: Vec2,
    /// Newtons, for the whole width. Zero when it hangs in the air.
    pub pressing: f64,
    /// Newtons it applies to the structure, with its push to drive or brake. Zero on fixed road.
    pub on_structure: Vec2,
}

/// How far it has got.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Driving {
    Crossing,
    /// All its wheels have stood on the road at the end of the route. It stays that way.
    Arrived,
    /// It lies on the ground, or has come down with road that does and can drive on there. It stays that
    /// way.
    ///
    /// PLACEHOLDER (#295): whether it could still arrive.
    Fallen,
}

/// What holds a vehicle up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Support {
    AllWheels,
    /// It bounces, tips, or has lost some of the surface.
    SomeWheels,
    /// It falls. After a bump this can be for a moment only.
    Nothing,
}

impl VehicleState {
    pub fn support(&self) -> Support {
        let touching = self.wheels.iter().filter(|w| w.pressing > 0.0).count();
        if touching == self.wheels.len() {
            Support::AllWheels
        } else if touching > 0 {
            Support::SomeWheels
        } else {
            Support::Nothing
        }
    }

    /// What the rules for passing a test need to know.
    pub fn progress(&self) -> Progress {
        match (self.driving, self.support()) {
            (Driving::Arrived, _) => Progress::Arrived,
            (Driving::Fallen, _) | (Driving::Crossing, Support::Nothing) => Progress::InTheAir,
            _ if self.velocity[0].hypot(self.velocity[1]) < STOPPED => Progress::Stopped,
            (Driving::Crossing, Support::AllWheels | Support::SomeWheels) => Progress::OnTheWay,
        }
    }
}

/// A stiff body on a spring and damper above each wheel.
pub(crate) struct MovingVehicle {
    axles: Vec<Axle>,
    mass: f64,
    /// Resistance to turning about its centre, in kg·m².
    inertia: f64,
    centre_height: f64,
    speed: f64,
    route: Route,
    ways: Ways,
    /// Found once the structure is known.
    surface: Option<Surface>,
    time: f64,
    spin: f64,
    state: VehicleState,
    /// The elements of road that wheels press on, and where.
    stands_on: Vec<(usize, Vec2)>,
    body: Body,
    /// Whether its body touched the ground at the last step.
    lies: bool,
    /// The ground that it can fall onto, as last seen.
    land: Option<Land>,
}

struct Axle {
    /// Metres in front of the centre.
    ahead: f64,
    mass: f64,
    /// Where the wheel stood at the last step, or `None` if it was in the air.
    stood: Option<Stood>,
    /// Whether it has left the road where there is none below, and has not stood since.
    in_hole: bool,
    /// The last known movement of the surface under the wheel.
    shift: Vec2,
}

/// What a wheel does at one step.
struct Contact {
    ground: Ground,
    pressing: f64,
}

struct Stood {
    height: f64,
    /// How far the spring was pressed together.
    pressed: f64,
}

impl MovingVehicle {
    /// Starts at speed on the road that leads to the structure, far enough back to stop at its end.
    ///
    /// The vehicle and the route must be usable.
    pub fn new(vehicle: &Vehicle, route: &Route, ways: Ways) -> Self {
        let centre = vehicle.centre();
        let height = vehicle.centre_height;
        let position = [route.from.x - centre, route.from.y + height];
        let front = (vehicle.axles.iter())
            .map(|a| a.position)
            .fold(f64::INFINITY, f64::min);
        let axles: Vec<Axle> = (vehicle.axles.iter())
            .map(|a| Axle {
                ahead: centre - a.position,
                mass: a.mass,
                stood: Some(Stood {
                    height: route.from.y,
                    pressed: SAG,
                }),
                in_hole: false,
                shift: [0.0; 2],
            })
            .collect();
        let run_up = vehicle.speed * vehicle.speed / (2.0 * CALM * PUSH) + BUMPER;
        let position = [position[0] + front - run_up, position[1]];
        let wheels = (axles.iter())
            .map(|a| Wheel {
                bottom: [position[0] + a.ahead, route.from.y],
                shift: [0.0; 2],
                pressing: a.mass * GRAVITY,
                on_structure: [0.0; 2],
            })
            .collect();
        Self {
            mass: vehicle.mass(),
            // The load over each axle, and a body as high again above its centre as below.
            inertia: (axles.iter())
                .map(|a| a.mass * (a.ahead * a.ahead + height * height / 3.0))
                .sum(),
            centre_height: height,
            speed: vehicle.speed,
            route: *route,
            ways,
            surface: None,
            time: 0.0,
            spin: 0.0,
            state: VehicleState {
                position,
                angle: 0.0,
                velocity: [vehicle.speed, 0.0],
                wheels,
                driving: Driving::Crossing,
            },
            body: Body::new(outermost(&axles), height),
            lies: false,
            land: None,
            axles,
            stands_on: Vec::new(),
        }
    }

    pub fn state(&self) -> &VehicleState {
        &self.state
    }

    /// The elements of road that wheels press on, and where.
    pub fn stands_on(&self) -> &[(usize, Vec2)] {
        &self.stands_on
    }

    /// Whether it may be about to hit the ground.
    pub fn falls(&self) -> bool {
        self.body.falls()
    }

    pub fn see_land(&mut self, land: Option<&Land>) {
        self.land = land.cloned();
    }

    /// Says that the road it stands on has come down.
    pub fn fall(&mut self) {
        if self.state.driving == Driving::Crossing {
            self.state.driving = Driving::Fallen;
        }
    }

    /// Moves on by `duration` seconds and returns what the wheels do to the structure.
    fn advance(&mut self, structure: &Motion, duration: f64) -> Vec<Force> {
        let surface =
            (self.surface).get_or_insert_with(|| Surface::new(structure, &self.ways, &self.route));
        surface.follow(structure);
        let state = &self.state;
        let velocity = state.velocity;
        let position = [0, 1].map(|c| state.position[c] + duration * velocity[c]);
        let angle = state.angle + duration * self.spin;
        let (sin, cos) = angle.sin_cos();

        let mut wheels = Vec::new();
        let mut contacts = Vec::new();
        for axle in &mut self.axles {
            let along = |down: f64| {
                [
                    position[0] + axle.ahead * cos + down * sin,
                    position[1] + axle.ahead * sin - down * cos,
                ]
            };
            // Hanging free, the spring is as long as it gets.
            let hanging = along(self.centre_height + SAG);
            if axle.stood.is_none() && !road_below(surface, structure, &self.route, hanging) {
                axle.in_hole = true;
            }
            let reach = if axle.in_hole { CATCH } else { CLIMB };
            let ground = (cos > TIPPED)
                .then(|| {
                    ground_under(
                        surface,
                        structure,
                        &self.route,
                        hanging,
                        axle.stood.as_ref(),
                        reach,
                        duration,
                    )
                })
                .flatten();
            if let Some(ground) = ground {
                axle.shift = (ground.at).map_or([0.0; 2], |at| structure.displacement_at(at));
            }
            let Some(mut ground) = ground.filter(|g| g.height >= hanging[1]) else {
                axle.stood = None;
                contacts.push(None);
                wheels.push(Wheel {
                    bottom: hanging,
                    shift: axle.shift,
                    pressing: 0.0,
                    on_structure: [0.0; 2],
                });
                continue;
            };
            // It gets up the end of a member as it does a step, without being pushed back.
            if ground.slope.abs() > FACE {
                ground.slope = 0.0;
            }
            // It rides up a step instead of jumping.
            let height = axle.stood.as_ref().map_or(ground.height, |stood| {
                let slope = CLIMB_SLOPE.max(ground.slope.abs());
                let climb = slope * velocity[0].abs() + CLIMB_SPEED + ground.rising.max(0.0);
                ground.height.min(stood.height + climb * duration)
            });
            let pressed = height - hanging[1];
            let pressing_in =
                (axle.stood.as_ref()).map_or(0.0, |s| (pressed - s.pressed) / duration);
            let stiffness = axle.mass * GRAVITY / SAG;
            let damping = 2.0 * DAMPING * (stiffness * axle.mass).sqrt();
            let limit = HARDEST * axle.mass * GRAVITY;
            let pressing = (stiffness * pressed + damping * pressing_in).clamp(0.0, limit);
            axle.stood = Some(Stood { height, pressed });
            axle.in_hole = false;
            contacts.push(Some(Contact { ground, pressing }));
            wheels.push(Wheel {
                bottom: [hanging[0], height],
                shift: axle.shift,
                pressing,
                on_structure: [0.0; 2],
            });
        }

        let target = match self.state.driving {
            Driving::Crossing | Driving::Fallen if !self.lies => {
                careful_speed(surface, &wheels, self.speed)
            }
            _ => 0.0,
        };
        let all_pressing: f64 = wheels.iter().map(|w| w.pressing).sum();
        let mut push = [0.0, -self.mass * GRAVITY];
        let mut turn = 0.0;
        let mut forces = Vec::new();
        for (wheel, contact) in wheels.iter_mut().zip(&contacts) {
            let Some(Contact { ground, pressing }) = contact else {
                continue;
            };
            if *pressing == 0.0 {
                continue;
            }
            let tangent = [1.0, ground.slope].map(|c| c / ground.slope.hypot(1.0));
            let speed = velocity[0] * tangent[0] + velocity[1] * tangent[1];
            let reaction = if speed < target { SPEED_UP } else { SLOW_DOWN };
            // Enough to hold the vehicle on the slope and to correct its speed. The wheels share
            // this by how hard they press, because some may be in the air.
            let wanted = self.mass * pressing / all_pressing
                * (GRAVITY * tangent[1] + ((target - speed) / reaction).clamp(-PUSH, PUSH));
            let grip = GRIP * pressing;
            let drive = wanted.clamp(-grip, grip);
            let force = [
                drive * tangent[0] - pressing * tangent[1],
                drive * tangent[1] + pressing * tangent[0],
            ];
            push = [push[0] + force[0], push[1] + force[1]];
            turn += (wheel.bottom[0] - position[0]) * force[1]
                - (wheel.bottom[1] - position[1]) * force[0];
            if let Some(at) = ground.at {
                wheel.on_structure = force.map(|f| -f);
                forces.push(Force {
                    at,
                    newtons: wheel.on_structure,
                });
            }
        }
        self.stands_on = (wheels.iter().zip(&contacts))
            .filter_map(|(wheel, contact)| {
                let Contact { ground, pressing } = contact.as_ref()?;
                let at = ground.at.filter(|_| ground.is_road && *pressing > 0.0)?;
                Some((at.element, wheel.bottom))
            })
            .collect();
        let all_on_far_road =
            (wheels.iter()).all(|w| w.pressing > 0.0 && w.bottom[0] >= self.route.to.x);

        let [rear, front] = outermost(&self.axles);
        let presses = [rear, front].map(|ahead| {
            (self.axles.iter().zip(&wheels)).any(|(a, w)| a.ahead == ahead && w.pressing > 0.0)
        });
        self.body.stand(presses, cos <= TIPPED, duration);
        let pose = Pose {
            position,
            angle,
            velocity,
            spin: self.spin,
            mass: self.mass,
            inertia: self.inertia,
        };
        let landed = (self.land.as_ref()).and_then(|land| self.body.land(&pose, land));
        self.lies = landed.is_some();
        if let Some(landed) = landed {
            push = [0, 1].map(|c| push[c] + landed.push[c]);
            turn += landed.turn;
            self.fall();
        }

        if let Some(land) = &self.land {
            for wheel in wheels.iter_mut().filter(|w| w.pressing == 0.0) {
                // The ground pushes its spring together.
                let up = land
                    .under(wheel.bottom)
                    .map_or(0.0, |spot| spot.depth.min(2.0 * SAG));
                wheel.bottom = [wheel.bottom[0] - up * sin, wheel.bottom[1] + up * cos];
            }
        }

        self.spin += duration * turn / self.inertia;
        self.state = VehicleState {
            position,
            angle,
            velocity: [0, 1].map(|c| velocity[c] + duration * push[c] / self.mass),
            wheels,
            driving: match self.state.driving {
                Driving::Crossing if all_on_far_road => Driving::Arrived,
                driving => driving,
            },
        };
        forces
    }
}

/// How far the rear and the front axle are ahead of the centre, in metres.
fn outermost(axles: &[Axle]) -> [f64; 2] {
    let places = || axles.iter().map(|axle| axle.ahead);
    [
        places().fold(f64::INFINITY, f64::min),
        places().fold(f64::NEG_INFINITY, f64::max),
    ]
}

/// The speed at which it can still slow down for every bend, and stop before a wall.
fn careful_speed(surface: &Surface, wheels: &[Wheel], most: f64) -> f64 {
    let places = || wheels.iter().map(|w| w.bottom[0]);
    let back = places().fold(f64::INFINITY, f64::min);
    let front = places().fold(f64::NEG_INFINITY, f64::max);
    let before = |x: f64, speed: f64| {
        let room = (x - front).max(0.0);
        (speed * speed + 2.0 * CALM * PUSH * room).sqrt()
    };
    let for_bends = (surface.bends().iter())
        .filter(|(x, bend)| *x >= back && *bend > 0.0)
        .map(|&(x, bend)| before(x, (THROW / bend).max(CRAWL)));
    let for_wall = surface.wall().map(|x| before(x - BUMPER, 0.0));
    for_bends.chain(for_wall).fold(most, f64::min)
}

/// The fixed road at `x`, if there is any at these heights.
fn fixed_road(surface: &Surface, route: &Route, x: f64, between: [f64; 2]) -> Option<Ground> {
    let level = if x <= route.from.x + LIP {
        route.from.y
    } else if x >= route.to.x - LIP {
        route.to.y
    } else {
        return None;
    };
    let [rise, slope] = surface.ramps().on(On::Fixed, [x, level]);
    let height = level + rise;
    (between[0]..=between[1])
        .contains(&height)
        .then_some(Ground {
            height,
            slope,
            rising: 0.0,
            at: None,
            is_road: true,
        })
}

/// Whether a wheel in the air can come down on the road.
fn road_below(surface: &Surface, structure: &Motion, route: &Route, hanging: Vec2) -> bool {
    let between = [hanging[1] - DEEP, hanging[1] + CATCH];
    fixed_road(surface, route, hanging[0], between).is_some()
        || (surface.under_wheel(structure, hanging[0], between, 0.0)).is_some_and(|g| g.is_road)
}

/// What is under a wheel whose lowest point hangs at `hanging` when nothing holds it. It may be out
/// of reach a little further down.
fn ground_under(
    surface: &Surface,
    structure: &Motion,
    route: &Route,
    hanging: Vec2,
    stood: Option<&Stood>,
    reach: f64,
    duration: f64,
) -> Option<Ground> {
    let from = stood.map_or(hanging[1], |s| s.height.max(hanging[1]));
    // Looks lower than it reaches, so that a wheel that bounces off a deck comes back to it instead
    // of landing on something steep that comes up through the deck there.
    let between = [hanging[1] - CLIMB, from + reach];
    let Some(road) = fixed_road(surface, route, hanging[0], between) else {
        return surface.under_wheel(structure, hanging[0], between, duration);
    };
    (surface.at(structure, hanging[0], between, duration))
        .filter(|built| built.height >= road.height)
        .or(Some(road))
}

impl LoadCase for MovingVehicle {
    fn forces(&mut self, structure: &Motion, time: f64) -> Vec<Force> {
        let duration = time - self.time;
        self.time = time;
        self.advance(structure, duration)
    }
}

#[cfg(test)]
mod tests {
    use bh_fea::{Axis, IsotropicElastic, Loads, Mesh, Model, Section, Solver};
    use bh_model::{Axle, Point};

    use super::*;

    const STEP: f64 = 1.0 / 120.0;

    fn vehicle(axles: &[(f64, f64)], speed: f64) -> Vehicle {
        Vehicle {
            axles: (axles.iter())
                .map(|&(position, mass)| Axle { position, mass })
                .collect(),
            centre_height: 1.2,
            speed,
        }
    }

    fn level(from: f64, to: f64) -> Route {
        Route {
            from: Point { x: from, y: 0.0 },
            to: Point { x: to, y: 0.0 },
        }
    }

    /// A beam from 0 to `span` with its top at zero, on a pin and a roller at its lower corners.
    fn beam(span: f64, height: f64, youngs_modulus: f64) -> Model {
        let along = (2.0 * span / height).min(48.0) as usize;
        let mut model = Model {
            contacts: vec![],
            rollers: vec![],
            bonds: vec![],
            cables: vec![],
            mesh: Mesh::mapped(along, 2, 0, |s, t| [span * s, height * (t - 1.0)]),
            ..Model::default()
        };
        model.sections.push(Section {
            material: IsotropicElastic::new(youngs_modulus, 0.3).unwrap(),
            thickness: 1.0,
        });
        let corner = |x: f64| {
            let near = |p: &Vec2| (p[0] - x).abs() < 1e-9 && (p[1] + height).abs() < 1e-9;
            model.mesh.nodes.iter().position(near).unwrap()
        };
        let (left, right) = (corner(0.0), corner(span));
        model.supports = vec![(left, Axis::X), (left, Axis::Y), (right, Axis::Y)];
        model
    }

    #[test]
    fn progress_tells_a_hop_and_a_stop_from_having_arrived() {
        let state = |driving, pressing: [f64; 2], speed| VehicleState {
            position: [0.0; 2],
            angle: 0.0,
            velocity: [speed, 0.0],
            wheels: (pressing.iter())
                .map(|&pressing| Wheel {
                    bottom: [0.0; 2],
                    shift: [0.0; 2],
                    pressing,
                    on_structure: [0.0; 2],
                })
                .collect(),
            driving,
        };
        for (driving, pressing, speed, expected) in [
            (Driving::Crossing, [1.0, 1.0], 1.0, Progress::OnTheWay),
            (Driving::Crossing, [0.0, 1.0], -1.0, Progress::OnTheWay),
            (Driving::Crossing, [1.0, 1.0], 0.0, Progress::Stopped),
            (Driving::Crossing, [0.0, 0.0], 0.0, Progress::InTheAir),
            (Driving::Fallen, [1.0, 1.0], 1.0, Progress::InTheAir),
            (Driving::Arrived, [0.0, 0.0], 1.0, Progress::Arrived),
            (Driving::Arrived, [1.0, 1.0], 0.0, Progress::Arrived),
        ] {
            assert_eq!(state(driving, pressing, speed).progress(), expected);
        }
    }

    #[test]
    fn the_fixed_road_slopes_where_a_ramp_lies_on_it() {
        // The deck begins with the route, half a metre above it.
        let mut model = beam(12.0, 1.0, 2e11);
        model.mesh.nodes.iter_mut().for_each(|node| node[1] += 0.5);
        let motion = Motion::new(model, &[1000.0], 0.0).unwrap();
        let route = level(0.0, 12.0);
        let surface = Surface::new(&motion, &Ways::default(), &route);
        let look = |x| fixed_road(&surface, &route, x, [-1.0, 1.0]).unwrap();
        for (x, slope) in [(-1.5, 0.25), (13.5, -0.25)] {
            assert!((look(x).slope - slope).abs() < 1e-6, "{:?}", look(x));
            assert!((look(x).height - 0.25).abs() < 0.03, "{:?}", look(x));
        }
        assert_eq!((look(-5.0).slope, look(-5.0).height), (0.0, 0.0));
    }

    #[test]
    fn reactions_and_moment_follow_the_influence_lines() {
        const SPAN: f64 = 12.0;
        const HEIGHT: f64 = 1.0;
        let model = beam(SPAN, HEIGHT, 2e11);
        let near = |p: &Vec2| (p[0] - SPAN / 2.0).hypot(p[1] + HEIGHT) < 1e-9;
        let middle = model.mesh.nodes.iter().position(near).unwrap();
        let of_middle = (model.mesh.elements.iter())
            .position(|e| e.nodes.contains(&middle))
            .unwrap();
        let corner = (model.mesh.elements[of_middle].nodes.iter())
            .position(|&n| n == middle)
            .unwrap();
        let solver = Solver::new(model.clone()).unwrap();
        let mut structure = Motion::new(model, &[7850.0], 0.002).unwrap();
        let axles = [(0.0, 6e3), (4.0, 10e3), (5.2, 9e3)];
        let mut moving = MovingVehicle::new(
            &vehicle(&axles, 3.0),
            &level(-LIP, SPAN + LIP),
            Ways::default(),
        );
        // The road reaches exactly to the beam. Never stand where they meet.
        moving.state.position[0] = -LIP - 0.01 - moving.axles[0].ahead;
        let weight = 25e3 * GRAVITY;
        let largest_moment = weight * SPAN / 4.0;
        for step in 1..=720 {
            let time = f64::from(step) * STEP;
            let mut loads = Loads::new(structure.model());
            for Force { at, newtons } in moving.forces(&structure, time) {
                loads.point(structure.model(), at, newtons).unwrap();
            }
            let still = solver.solve(&loads).unwrap();
            let reactions = solver.reactions(&still, &loads);
            let (mut left, mut right, mut moment) = (0.0, 0.0, 0.0);
            for (position, mass) in axles {
                let x = 3.0 * time - position - LIP - 0.01;
                if (0.0..=SPAN).contains(&x) {
                    left += mass * GRAVITY * (1.0 - x / SPAN);
                    right += mass * GRAVITY * x / SPAN;
                    moment += mass * GRAVITY * x.min(SPAN - x) / 2.0;
                }
            }
            for (found, expected) in [(reactions[1], left), (reactions[2], right)] {
                let error = (found - expected).abs() / weight;
                assert!(error < 0.01, "at {time}: {found} not {expected}");
            }
            // Bending stress is 6M/bd² at the edges.
            let stress = solver.nodal_stresses(&still, of_middle)[corner].xx;
            let error = (stress * HEIGHT * HEIGHT / 6.0 - moment).abs() / largest_moment;
            assert!(error < 0.03, "at {time}: off by {error}");
            structure.step(&loads, STEP).unwrap();
        }
        assert_eq!(moving.state().driving, Driving::Arrived);
    }

    #[test]
    fn does_not_shake_a_light_bridge_harder_and_harder() {
        // A truck that weighs four times as much as the thin timber under it, hardly moving.
        let model = beam(12.0, 0.25, 1.1e10);
        let mut structure = Motion::new(model, &[500.0], 0.002).unwrap();
        let mut weight = Loads::new(structure.model());
        weight
            .body(structure.model(), |_| [0.0, -500.0 * GRAVITY])
            .unwrap();
        let slow = vehicle(&[(0.0, 3e3), (3.0, 3e3)], 0.01);
        let mut moving = MovingVehicle::new(&slow, &level(0.0, 12.0), Ways::default());
        moving.state.position[0] = 6.0;
        let mut presses = Vec::new();
        for step in 1..=1200 {
            let mut loads = weight.clone();
            for Force { at, newtons } in moving.forces(&structure, f64::from(step) * STEP) {
                loads.point(structure.model(), at, newtons).unwrap();
            }
            structure.step(&loads, STEP).unwrap();
            presses.push(moving.state().wheels[0].pressing / (3e3 * GRAVITY));
        }
        let swing = |part: &[f64]| part.iter().map(|p| (p - 1.0).abs()).fold(0.0, f64::max);
        assert!(swing(&presses[..240]) > 0.1, "it was let go at once");
        let late = swing(&presses[960..]);
        assert!(late < 0.01, "still {late}");
    }

    /// Drives over a shape that cannot move, from (along, across), and returns every state with
    /// the force on the shape.
    fn drive_over(
        shape: impl Fn(f64, f64) -> Vec2,
        vehicle: &Vehicle,
        route: &Route,
        seconds: f64,
    ) -> Vec<(VehicleState, Vec2)> {
        let mut model = beam(1.0, 1.0, 2e11);
        model.mesh = Mesh::mapped(20, 1, 0, shape);
        model.supports.clear();
        let structure = Motion::new(model, &[7850.0], 0.0).unwrap();
        let mut moving = MovingVehicle::new(vehicle, route, Ways::default());
        (1..=(seconds / STEP) as usize)
            .map(|step| {
                let forces = moving.forces(&structure, step as f64 * STEP);
                let total = forces.iter().fold([0.0; 2], |sum: Vec2, f| {
                    [sum[0] + f.newtons[0], sum[1] + f.newtons[1]]
                });
                (moving.state().clone(), total)
            })
            .collect()
    }

    #[test]
    fn on_a_slope_it_presses_straight_down_with_its_weight() {
        let ramp = |s: f64, t: f64| [40.0 * s, 8.0 * s + t - 1.0];
        let truck = vehicle(&[(0.0, 4e3), (4.0, 6e3)], 5.0);
        let route = Route {
            from: Point { x: 0.0, y: 0.0 },
            to: Point { x: 40.0, y: 8.0 },
        };
        let states = drive_over(ramp, &truck, &route, 6.0);
        let (state, force) = states.last().unwrap();
        let weight = 1e4 * GRAVITY;
        assert!((force[1] / weight + 1.0).abs() < 0.01, "{force:?}");
        assert!(force[0].abs() / weight < 0.01, "{force:?}");
        assert!((state.angle - 0.2f64.atan()).abs() < 0.02);
        assert!((state.velocity[0].hypot(state.velocity[1]) - 5.0).abs() < 0.1);
    }

    #[test]
    fn climbs_only_as_steep_as_its_grip_and_speed_allow() {
        // Level at first, then steeper and steeper.
        let slope = |x: f64| ((x - 20.0) / 10.0).max(0.0);
        let bowl = |s: f64, t: f64| {
            let x = 40.0 * s;
            [x, 5.0 * slope(x) * slope(x) + t - 1.0]
        };
        let truck = vehicle(&[(0.0, 4e3), (4.0, 6e3)], 5.0);
        let states = drive_over(bowl, &truck, &level(0.0, 60.0), 20.0);
        let furthest = (states.iter())
            .map(|(s, _)| s.wheels[1].bottom[0])
            .fold(0.0, f64::max);
        // Its back wheels carry the most up there. Where the slope passes its grip it still has some of its speed. Going on for a distance
        // d from there takes g·d²/20 from v²/2.
        let grips = 20.0 + 10.0 * GRIP;
        // The upward curve presses the wheels a little harder, which is worth up to a fifth more.
        let rolls_on = 1.2 * (20.0 * 5.0 * 5.0 / 2.0 / GRAVITY).sqrt();
        assert!((grips..grips + rolls_on).contains(&furthest), "{furthest}");
    }

    #[test]
    fn a_wheel_that_bounces_off_a_deck_does_not_land_on_an_arch_through_it() {
        let deck = |s: f64, t: f64| [20.0 * s, t - 1.0];
        let arch = |s: f64, t: f64| [2.0 + 10.0 * s, 10.0 * s + t - 3.0];
        let mut model = beam(1.0, 1.0, 2e11);
        model.mesh = Mesh::mapped(20, 1, 0, deck);
        model.mesh.append(&Mesh::mapped(20, 1, 0, arch));
        model.supports.clear();
        let structure = Motion::new(model, &[7850.0], 0.0).unwrap();
        let route = level(0.0, 20.0);
        let surface = Surface::new(&structure, &Ways::default(), &route);
        // The top of the arch is at 0.5 here.
        let found =
            ground_under(&surface, &structure, &route, [4.5, 0.3], None, CLIMB, STEP).unwrap();
        assert!(found.height.abs() < 1e-9, "{found:?}");
    }

    #[test]
    fn a_wheel_is_over_a_hole_where_no_road_is_near_below() {
        let deck = |s: f64, t: f64| [2.0 + 8.0 * s, t - 1.0];
        let mut model = beam(1.0, 1.0, 2e11);
        model.mesh = Mesh::mapped(20, 1, 0, deck);
        model.supports.clear();
        let structure = Motion::new(model, &[7850.0], 0.0).unwrap();
        // The bank ends 2 m before the deck.
        let route = level(0.0, 20.0);
        let mut surface = Surface::new(&structure, &Ways::default(), &route);
        let over_road = |surface: &Surface, x, y| road_below(surface, &structure, &route, [x, y]);
        // The road does not get to the deck, so nothing but the banks is road.
        assert!(!over_road(&surface, 5.0, 0.5));
        assert!(over_road(&surface, -1.0, 0.5) && over_road(&surface, 21.0, 0.5));
        surface = Surface::new(&structure, &Ways::default(), &level(2.0, 20.0));
        assert!(over_road(&surface, 5.0, 0.5) && over_road(&surface, 5.0, DEEP - 0.1));
        assert!(!over_road(&surface, 5.0, DEEP + 0.1));
        assert!(!over_road(&surface, 11.0, 0.5));
    }

    #[test]
    fn falls_freely_where_nothing_holds_it() {
        let truck = vehicle(&[(0.0, 4e3), (4.0, 6e3)], 5.0);
        let far_away = |s: f64, t: f64| [s, t - 1000.0];
        let states = drive_over(far_away, &truck, &level(0.0, 1000.0), 5.0);
        let support: Vec<Support> = states.iter().map(|(s, _)| s.support()).collect();
        // The front goes first, and once the back has gone too, nothing holds it again.
        let tips = support.iter().position(|&s| s == Support::SomeWheels);
        let falls = support.iter().position(|&s| s == Support::Nothing).unwrap();
        assert!(tips.is_some_and(|at| at < falls));
        assert!(support[falls..].iter().all(|&s| s == Support::Nothing));
        let speeds = [falls, falls + 120].map(|at| states[at].0.velocity[1]);
        assert!((speeds[0] - speeds[1] - GRAVITY).abs() < 1e-6);
        let last = &states.last().unwrap().0;
        assert!(last.angle < -0.1, "nose down");
        assert_eq!(last.driving, Driving::Crossing);
    }
}
