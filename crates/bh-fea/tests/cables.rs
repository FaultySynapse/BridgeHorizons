//! Parts that only pull, against known results. Each test states its tolerance.

mod support;

use bh_fea::{
    Axis, Cable, FeaError, Loads, MaterialPoint, Mesh, Model, Motion, Solver, Stiffness, Stress,
    Tie, Vec2,
};
use support::*;

const DENSITY: f64 = 7850.0;
const GRAVITY: f64 = 9.81;

#[track_caller]
fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = actual / expected - 1.0;
    assert!(
        error.abs() <= tolerance,
        "expected {expected:e}, got {actual:e}: off by {:.3}%",
        100.0 * error
    );
}

fn is_near(a: Vec2, b: Vec2) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
}

const G: f64 = 0.577_350_3;

/// Bars that are joined at the middle of their ends, by pins or to the ground.
#[derive(Default)]
struct Frame {
    model: Model,
    bars: Vec<Bar>,
    ends: Vec<End>,
}

struct End {
    place: Vec2,
    /// Where it is joined to others.
    points: Vec<MaterialPoint>,
    nodes: Vec<usize>,
}

struct Bar {
    first: usize,
    along: usize,
    direction: Vec2,
    is_cable: bool,
}

impl Frame {
    fn new() -> Self {
        let mut frame = Self::default();
        frame.model.sections.push(steel(1.0));
        frame
    }

    fn add(&mut self, from: Vec2, to: Vec2, depth: f64, along: usize, is_cable: bool) {
        let gap = [to[0] - from[0], to[1] - from[1]];
        let length = gap[0].hypot(gap[1]);
        let direction = gap.map(|c| c / length);
        // More would make a cable stiffer when it is bent.
        let across = if is_cable { 1 } else { 2 };
        let mesh = Mesh::mapped(along, across, 0, |s, t| {
            let up = depth * (t - 0.5);
            [
                from[0] + gap[0] * s - direction[1] * up,
                from[1] + gap[1] * s + direction[0] * up,
            ]
        });
        let (_, first) = self.model.mesh.append(&mesh);
        for (place, element, side) in [(from, first, -1.0), (to, first + (along - 1) * across, 1.0)]
        {
            // A bar turns about a pin. A cable is held all across, because it has no stiffness to
            // spread the pull from one point.
            let [_, b, c, d, _, right, _, left] = self.model.mesh.elements[element].nodes;
            let a = self.model.mesh.elements[element].nodes[0];
            let (across, nodes) = match (is_cable, side < 0.0) {
                (true, true) => (vec![-G, G], vec![a, left, d]),
                (true, false) => (vec![-G, G], vec![b, right, c]),
                (false, true) => (vec![1.0], vec![d]),
                (false, false) => (vec![1.0], vec![c]),
            };
            let points: Vec<_> = (across.into_iter())
                .map(|across| MaterialPoint {
                    element,
                    local: [side, across],
                })
                .collect();
            for other in self.ends.iter().filter(|end| is_near(end.place, place)) {
                for (a, b) in (other.points.iter()).flat_map(|a| points.iter().map(move |b| (a, b)))
                {
                    self.model.ties.push(Tie {
                        a: *a,
                        b: *b,
                        stiffness: Stiffness::uniform(1e13),
                    });
                }
            }
            self.ends.push(End {
                place,
                points,
                nodes,
            });
        }
        self.bars.push(Bar {
            first,
            along,
            direction,
            is_cable,
        });
    }

    fn hold(&mut self, place: Vec2) {
        let ends = self.ends.iter().filter(|end| is_near(end.place, place));
        let nodes = ends.flat_map(|end| &end.nodes);
        (self.model.supports).extend(nodes.flat_map(|&n| [(n, Axis::X), (n, Axis::Y)]));
    }

    fn points_at(&self, place: Vec2) -> &[MaterialPoint] {
        let end = self.ends.iter().find(|end| is_near(end.place, place));
        &end.expect("something ends there").points
    }

    /// How far what is joined at a place has moved.
    fn mean(&self, place: Vec2, moved: impl Fn(MaterialPoint) -> Vec2) -> Vec2 {
        let points = self.points_at(place);
        let sum = |c: usize| points.iter().map(|&p| moved(p)[c]).sum::<f64>();
        [0, 1].map(|c| sum(c) / points.len() as f64)
    }

    fn middle(&self, bar: usize) -> MaterialPoint {
        MaterialPoint {
            element: self.bars[bar].first + self.bars[bar].along / 2,
            local: [-1.0, 0.0],
        }
    }

    fn model(&self) -> Model {
        let cables = self.bars.iter().filter(|bar| bar.is_cable);
        let cables = cables.map(|bar| Cable {
            elements: (bar.first..bar.first + bar.along)
                .map(|e| (e, bar.direction))
                .collect(),
        });
        Model {
            cables: cables.collect(),
            ..self.model.clone()
        }
    }

    fn motion(&self) -> Motion {
        Motion::new(self.model(), &[DENSITY], 0.002).unwrap()
    }

    /// The mean pull in a cable halfway, in newtons. `stresses` are those of an element's nodes.
    fn pull(&self, cable: usize, stresses: impl Fn(usize) -> [Stress; 8]) -> f64 {
        let Bar {
            direction: [x, y], ..
        } = self.bars[cable];
        let along = stresses(self.middle(cable).element)
            .map(|s| s.xx * x * x + s.yy * y * y + 2.0 * s.xy * x * y);
        along.iter().sum::<f64>() / 8.0 * DEPTH
    }

    /// A force on what is joined at a place.
    fn force(&self, place: Vec2, force: Vec2) -> Loads {
        let mut loads = Loads::new(&self.model);
        let points = self.points_at(place);
        let share = force.map(|f| f / points.len() as f64);
        for &at in points {
            loads.point(&self.model, at, share).unwrap();
        }
        loads
    }

    fn weight(&self) -> Loads {
        let mut loads = Loads::new(&self.model);
        (loads.body(&self.model, |_| [0.0, -DENSITY * GRAVITY])).unwrap();
        loads
    }
}

/// Steps through a time in seconds, with a load that comes on evenly over the first half of it.
fn step_with(motion: &mut Motion, load: &Loads, seconds: f64) {
    const RATE: f64 = 120.0;
    let count = (seconds * RATE) as usize;
    for i in 1..=count {
        let mut loads = Loads::new(motion.model());
        let share = (2.0 * i as f64 / count as f64).min(1.0);
        loads.add(load, share).unwrap();
        motion.step(&loads, 1.0 / RATE).unwrap();
    }
}

const DEPTH: f64 = 0.05;

#[test]
fn two_cables_share_a_load_that_hangs_between_them() {
    let (left, right, low) = ([-4.0, 3.0], [4.0, 3.0], [0.0, 0.0]);
    let mut frame = Frame::new();
    frame.add(left, low, DEPTH, 20, true);
    frame.add(low, right, DEPTH, 20, true);
    frame.hold(left);
    frame.hold(right);
    let load = frame.force(low, [0.0, -1e6]);
    let pull = 1e6 / 2.0 / 0.6;
    let down = pull * 5.0 / (E * DEPTH) / 0.6;

    let solver = Solver::new(frame.model()).unwrap();
    let solution = solver.solve(&load).unwrap();
    let mut motion = frame.motion();
    motion.rest(&load).unwrap();
    for bar in [0, 1] {
        let still = frame.pull(bar, |e| solver.nodal_stresses(&solution, e));
        assert_within(still, pull, 0.002);
        let moving = frame.pull(bar, |e| motion.nodal_stresses(e));
        assert_within(moving, pull, 0.003);
    }
    assert_within(
        -frame.mean(low, |p| solver.displacement_at(&solution, p))[1],
        down,
        0.01,
    );
    assert_within(
        -frame.mean(low, |p| motion.displacement_at(p))[1],
        down,
        0.03,
    );
}

#[test]
fn cables_do_not_hold_up_what_stands_on_them() {
    let (left, right, high) = ([-4.0, 0.0], [4.0, 0.0], [0.0, 3.0]);
    let mut frame = Frame::new();
    frame.add(left, high, DEPTH, 20, true);
    frame.add(high, right, DEPTH, 20, true);
    frame.hold(left);
    frame.hold(right);
    let solver = Solver::new(frame.model()).unwrap();
    let down = solver.solve(&frame.force(high, [0.0, -1e5]));
    assert!(matches!(down, Err(FeaError::Unstable { .. })));
    assert!(solver.solve(&frame.force(high, [0.0, 1e5])).is_ok());
}

#[test]
fn a_tight_cable_resists_being_moved_sideways() {
    let (left, middle, right) = ([0.0, 0.0], [5.0, 0.0], [10.0, 0.0]);
    let mut frame = Frame::new();
    frame.add(left, middle, DEPTH, 20, true);
    frame.add(middle, right, DEPTH, 20, true);
    frame.hold(left);
    let ends = frame.ends.iter().filter(|end| is_near(end.place, right));
    let nodes = ends.flat_map(|end| &end.nodes);
    (frame.model.supports).extend(nodes.map(|&n| (n, Axis::Y)));
    let tight = frame.force(right, [1e7, 0.0]);
    let solver = Solver::under(frame.model(), &tight).unwrap();
    let mut loads = frame.force(middle, [0.0, -1e5]);
    loads.add(&tight, 1.0).unwrap();
    let solution = solver.solve(&loads).unwrap();
    // It makes a V in which both sides pull up.
    let down = -frame.mean(middle, |p| solver.displacement_at(&solution, p))[1];
    assert_within(down, 1e5 * 10.0 / (4.0 * 1e7), 0.02);
}

/// Two posts and a beam on pins, with a diagonal each way.
fn braced(diagonals: [bool; 2]) -> Frame {
    let mut frame = Frame::new();
    for (diagonal, (from, to)) in diagonals.into_iter().zip([(A, C), (B, D)]) {
        if diagonal {
            frame.add(from, to, DEPTH, 20, true);
        }
    }
    for (from, to) in [(A, D), (D, C), (B, C)] {
        frame.add(from, to, 0.2, 10, false);
    }
    frame.hold(A);
    frame.hold(B);
    frame
}

const A: Vec2 = [0.0, 0.0];
const B: Vec2 = [4.0, 0.0];
const C: Vec2 = [4.0, 3.0];
const D: Vec2 = [0.0, 3.0];

#[test]
fn the_pushed_diagonal_of_a_braced_frame_goes_slack() {
    let frame = braced([true, true]);
    let solver = Solver::new(frame.model()).unwrap();
    for (side, taut, alone) in [(1.0, 0, [true, false]), (-1.0, 1, [false, true])] {
        let load = [side * 1e6, 0.0];
        let whole = 1e6 / 0.8;

        let solution = solver.solve(&frame.force(D, load)).unwrap();
        let pull = |bar| frame.pull(bar, |e| solver.nodal_stresses(&solution, e));
        assert_within(pull(taut), whole, 0.002);
        assert!(
            pull(1 - taut).abs() < 1e-6 * whole,
            "{}",
            pull(1 - taut) / whole
        );
        let across = frame.mean(D, |p| solver.displacement_at(&solution, p))[0];

        // It moves as if the slack one were not there.
        let without = braced(alone);
        let other = Solver::new(without.model()).unwrap();
        let solution = other.solve(&without.force(D, load)).unwrap();
        let expected = without.mean(D, |p| other.displacement_at(&solution, p))[0];
        assert_within(across, expected, 0.001);

        let mut motion = frame.motion();
        step_with(&mut motion, &frame.force(D, load), 2.0);
        let pull = |bar| frame.pull(bar, |e| motion.nodal_stresses(e));
        // The slack one is bent aside, which takes a little of the load.
        assert_within(pull(taut), whole, 0.02);
        assert!(pull(1 - taut).abs() < 0.02 * whole);
    }
}

#[test]
fn a_level_cable_hangs_in_a_curve_under_its_own_weight() {
    const LENGTH: f64 = 20.0;
    const DEPTH: f64 = 0.02;
    let (left, right) = ([0.0, 0.0], [LENGTH, 0.0]);
    let mut frame = Frame::new();
    frame.add(left, right, DEPTH, 40, true);
    frame.hold(left);
    frame.hold(right);
    let mut motion = frame.motion();
    motion.rest(&frame.weight()).unwrap();
    // It pulls with wL²/8s where it sags by s, which stretches it by 8s²/3L.
    let sag = (3.0 * DENSITY * GRAVITY * LENGTH.powi(4) / (64.0 * E)).cbrt();
    assert_within(-motion.displacement_at(frame.middle(0))[1], sag, 0.03);
}

#[test]
fn a_cable_goes_slack_and_pulls_again() {
    // It holds a weight on a post that is pushed towards where the cable is held, and back.
    let (foot, top, ground) = ([0.0, 0.0], [0.0, 10.0], [-10.0, 0.0]);
    let mut frame = Frame::new();
    frame.add(foot, top, 0.5, 20, false);
    frame.add(ground, top, DEPTH, 40, true);
    let mesh = &frame.model.mesh;
    let root: Vec<usize> = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][1].abs() < 1e-9 && mesh.nodes[n][0] > -1.0)
        .collect();
    let root = root.into_iter().flat_map(|n| [(n, Axis::X), (n, Axis::Y)]);
    frame.model.supports.extend(root);
    frame.hold(ground);
    let solver = Solver::new(frame.model()).unwrap();
    let mut motion = frame.motion();
    for push in [-5e5, 2e6, -5e5] {
        let load = frame.force(top, [push, 0.0]);
        step_with(&mut motion, &load, 2.0);
        let pull = frame.pull(1, |e| motion.nodal_stresses(e));
        let solution = solver.solve(&load).unwrap();
        let still = frame.pull(1, |e| solver.nodal_stresses(&solution, e));
        if push > 0.0 {
            // Most of the push, at 45°. The post holds the rest, and it still sways.
            assert!(still > push, "{still}");
            assert_within(pull, still, 0.05);
        } else {
            assert!(still.abs() < 1e-6 * push.abs(), "{still}");
            assert!(pull.abs() < 0.02 * push.abs(), "{pull}");
        }
    }
    // Slack elements that flip back and forth would need several for every one of the 720 steps.
    let work = motion.work();
    assert!(work.factorisations < 720, "{work:?}");
}

#[test]
fn a_cable_let_go_at_one_end_swings_down_without_gaining_energy() {
    for depth in [0.02, 0.1] {
        let (left, right) = ([0.0, 0.0], [10.0, 0.0]);
        let mut frame = Frame::new();
        frame.add(left, right, depth, 40, true);
        frame.hold(left);
        let mut motion = frame.motion();
        let weight = frame.weight();
        let masses: Vec<f64> = weight.at_nodes().iter().map(|f| -f[1] / GRAVITY).collect();
        let mut last = 0.0;
        let mut fallen = 0.0f64;
        for _ in 0..240 {
            motion.step(&weight, 1.0 / 120.0).unwrap();
            let moving = motion.velocities().iter().zip(motion.displacements());
            // The shares of some nodes are negative, but add up to the right movement.
            let energy: f64 = (masses.iter().zip(moving))
                .map(|(m, (v, u))| m * ((v[0] * v[0] + v[1] * v[1]) / 2.0 + GRAVITY * u[1]))
                .sum();
            let height = masses
                .iter()
                .zip(motion.displacements())
                .map(|(m, u)| m * GRAVITY * u[1]);
            fallen = fallen.max(-height.sum::<f64>());
            assert!(energy <= last + 0.01 * fallen, "{energy} after {last}");
            last = energy;
        }
        // Hanging straight down would be half its length lower.
        let most: f64 = masses.iter().sum::<f64>() * GRAVITY * 5.0;
        assert!(fallen > 0.85 * most);
    }
}
