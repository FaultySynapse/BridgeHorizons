//! Movement in time and over large distances, against known results. Each test states its
//! tolerance.

mod support;

use std::f64::consts::{FRAC_PI_2, PI, TAU};

use bh_fea::{Axis, Loads, MaterialPoint, Mesh, Model, Motion, MotionError, Solver, Vec2};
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

/// Held all over its left end.
fn cantilever(length: f64, height: f64, along: usize, across: usize) -> Model {
    let mesh = bar(length, height, along, across);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    }
}

fn free(mesh: Mesh) -> Model {
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports: vec![],
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    }
}

fn motion(model: Model, friction_time: f64) -> Motion {
    Motion::new(model, &[DENSITY], friction_time).unwrap()
}

/// A force on the middle of the right end.
fn end_load(motion: &Motion, along: usize, across: usize, force: Vec2) -> Loads {
    let mut loads = Loads::new(motion.model());
    for j in 0..across {
        for local in [[1.0, -0.577], [1.0, 0.577]] {
            let at = MaterialPoint {
                element: (along - 1) * across + j,
                local,
            };
            let share = force.map(|f| f / (2 * across) as f64);
            loads.point(motion.model(), at, share).unwrap();
        }
    }
    loads
}

fn weight(motion: &Motion) -> Loads {
    let mut loads = Loads::new(motion.model());
    loads
        .body(motion.model(), |_| [0.0, -DENSITY * GRAVITY])
        .unwrap();
    loads
}

fn end(along: usize, across: usize) -> MaterialPoint {
    MaterialPoint {
        element: (along - 1) * across,
        local: [1.0, 1.0],
    }
}

#[test]
fn rest_agrees_with_the_static_solver_when_movement_is_small() {
    let model = cantilever(10.0, 1.0, 20, 2);
    let solver = Solver::new(model.clone()).unwrap();
    let mut motion = motion(model, 0.0);
    let loads = weight(&motion);
    motion.rest(&loads).unwrap();
    let expected = solver.solve(&loads).unwrap();
    // Within 0.1%: the droop is 1/5000 of the length.
    let tip = |u: &[Vec2]| u[node_at(&motion.model().mesh, 10.0, 0.0)][1];
    assert_within(
        tip(motion.displacements()),
        tip(&expected.displacements),
        1e-3,
    );
    let (a, b) = (
        motion.nodal_stresses(1),
        solver.nodal_stresses(&expected, 1),
    );
    assert_within(a[3].xx, b[3].xx, 1e-3);
}

#[test]
fn a_cantilever_bent_far_over_follows_the_elastica() {
    // Mattiasson, "Numerical results from large deflection beam and frame problems analysed by
    // means of elliptic integrals", 1981: movement of the end as a share of the length.
    let (length, height, along) = (10.0, 0.05f64, 100);
    let stiffness = E * height.powi(3) / 12.0;
    let mut motion = motion(cantilever(length, height, along, 2), 0.0);
    for (load, down, back) in [
        (1.0, 0.301_72, 0.056_43),
        (2.0, 0.493_46, 0.160_64),
        (5.0, 0.713_79, 0.387_63),
        (10.0, 0.810_61, 0.554_99),
    ] {
        let force = load * stiffness / (length * length);
        let loads = end_load(&motion, along, 2, [0.0, -force]);
        motion.rest(&loads).unwrap();
        let [x, y] = motion.displacement_at(end(along, 2));
        assert_within(-y / length, down, 2e-3);
        assert_within(-x / length, back, 4e-3);
    }
}

#[test]
fn a_column_buckles_at_eulers_load() {
    let (length, height, along) = (10.0, 0.2f64, 50);
    let critical = PI * PI * E * height.powi(3) / 12.0 / (4.0 * length * length);
    // A slight sideways push, so that there is a way to go.
    let sideways = |share: f64| {
        let mut motion = motion(cantilever(length, height, along, 2), 0.0);
        let push = share * critical;
        let loads = end_load(&motion, along, 2, [-push, push * 1e-6]);
        motion
            .rest(&loads)
            .map(|()| motion.displacement_at(end(along, 2))[1])
    };
    assert!(sideways(0.99).unwrap() < 0.01);
    assert_eq!(sideways(1.01), Err(MotionError::NoRest));
}

#[test]
fn a_cantilever_vibrates_at_its_natural_frequency() {
    let (length, height, along) = (10.0, 0.5, 40);
    let mut motion = motion(cantilever(length, height, along, 2), 0.0);
    let load = end_load(&motion, along, 2, [0.0, -1e4]);
    motion.rest(&load).unwrap();
    let start = motion.displacement_at(end(along, 2))[1];
    let nothing = Loads::new(motion.model());

    // Euler-Bernoulli, 1.8751² √(EI/m) / L². Shear and turning inertia take off 0.3%.
    let omega =
        1.875_104f64.powi(2) * (E * height * height / 12.0 / DENSITY).sqrt() / (length * length);
    let period = TAU / omega;
    let step = period / 100.0;
    let (mut crossings, mut last, mut peak) = (Vec::new(), start, 0.0f64);
    while crossings.len() < 9 {
        motion.step(&nothing, step).unwrap();
        let y = motion.displacement_at(end(along, 2))[1];
        if last * y < 0.0 {
            crossings.push(motion.time() - step * y / (y - last));
        }
        if crossings.len() == 8 {
            peak = peak.max(y.abs());
        }
        last = y;
    }
    assert_within((crossings[8] - crossings[0]) / 4.0, period, 0.01);
    // Hardly any is lost in four periods. The slowest vibration has 97% of the starting shape.
    assert_within(peak, 0.97 * start.abs(), 0.01);
}

#[test]
fn a_load_put_on_suddenly_moves_twice_as_far_as_at_rest() {
    let model = cantilever(10.0, 0.5, 20, 2);
    let mut motion = motion(model, 0.0);
    let load = end_load(&motion, 20, 2, [0.0, -1e5]);
    motion.rest(&load).unwrap();
    let at_rest = motion.displacement_at(end(20, 2))[1];
    motion.rest(&Loads::new(motion.model())).unwrap();
    let mut lowest = 0.0f64;
    for _ in 0..200 {
        motion.step(&load, 0.002).unwrap();
        lowest = lowest.min(motion.displacement_at(end(20, 2))[1]);
    }
    // Faster vibrations add a little to the slowest, which alone gives exactly 2.
    assert_within(lowest / at_rest, 2.0, 0.03);
}

#[test]
fn friction_takes_the_expected_share_of_each_swing() {
    // Friction stress over elastic stress is friction_time × ω, twice the damping ratio.
    let along = 20;
    let omega = 1.875_104f64.powi(2) * (E * 0.25 / 12.0 / DENSITY).sqrt() / 100.0;
    let ratio = 0.03;
    let mut motion = motion(cantilever(10.0, 0.5, along, 2), 2.0 * ratio / omega);
    let load = end_load(&motion, along, 2, [0.0, -1e4]);
    motion.rest(&load).unwrap();
    let start = motion.displacement_at(end(along, 2))[1];
    let nothing = Loads::new(motion.model());
    let steps = 1000;
    for _ in 0..steps {
        motion
            .step(&nothing, 4.0 * TAU / omega / steps as f64)
            .unwrap();
    }
    let left = motion.displacement_at(end(along, 2))[1] / start;
    assert_within(left, (-ratio * 4.0 * TAU).exp(), 0.05);
}

/// Total momentum and turning momentum about the origin, from 2×2 points per element.
fn momentum(motion: &Motion) -> [f64; 3] {
    let mesh = &motion.model().mesh;
    let area = {
        let e = &mesh.elements[0].nodes;
        (mesh.nodes[e[1]][0] - mesh.nodes[e[0]][0]) * (mesh.nodes[e[3]][1] - mesh.nodes[e[0]][1])
    };
    let g = 1.0 / 3f64.sqrt();
    let mut total = [0.0; 3];
    for (element, e) in mesh.elements.iter().enumerate() {
        let corner = mesh.nodes[e.nodes[0]];
        let size = [
            mesh.nodes[e.nodes[1]][0] - corner[0],
            mesh.nodes[e.nodes[3]][1] - corner[1],
        ];
        for local in [[-g, -g], [g, -g], [g, g], [-g, g]] {
            let at = MaterialPoint { element, local };
            let (u, v) = (motion.displacement_at(at), motion.velocity_at(at));
            let p = [0, 1].map(|c| corner[c] + size[c] * (local[c] + 1.0) / 2.0 + u[c]);
            let mass = DENSITY * area / 4.0;
            total[0] += mass * v[0];
            total[1] += mass * v[1];
            total[2] += mass * (p[0] * v[1] - p[1] * v[0]);
        }
    }
    total
}

#[test]
fn a_loose_piece_falls_and_keeps_turning() {
    let mut motion = motion(free(bar(4.0, 0.5, 8, 2)), 0.002);
    // Set it turning with a push up on one end and down on the other.
    let mut push = Loads::new(motion.model());
    for (element, local, force) in [(0, [-1.0, 0.0], -4e4), (14, [1.0, 0.0], 4e4)] {
        let at = MaterialPoint { element, local };
        push.point(motion.model(), at, [0.0, force]).unwrap();
    }
    let step = 1.0 / 120.0;
    for _ in 0..60 {
        motion.step(&push, step).unwrap();
    }
    let started = motion.time();
    let before = momentum(&motion);
    let fall = weight(&motion);
    for _ in 0..360 {
        motion.step(&fall, step).unwrap();
    }
    let after = momentum(&motion);
    let elapsed = motion.time() - started;
    let mass = DENSITY * 4.0 * 0.5;
    // The loads change suddenly, and it takes about half a step to follow.
    assert_within(after[1] - before[1], -mass * GRAVITY * elapsed, 2e-3);
    assert!((after[0] / before[2]).abs() < 1e-3);
    // Taken about the middle, which starts at x = 2 and falls straight down.
    let turning = |m: [f64; 3]| m[2] - 2.0 * m[1];
    assert_within(turning(after), turning(before), 0.02);
}

#[test]
fn a_bar_hung_from_one_end_swings_like_a_pendulum() {
    let length = 5.0;
    let mesh = bar(length, 0.25, 20, 2);
    let pin = node_at(&mesh, 0.0, 0.0);
    let mut model = free(mesh);
    model.supports = vec![(pin, Axis::X), (pin, Axis::Y)];
    let mut motion = motion(model, 0.0);
    let loads = weight(&motion);
    // Let go when level. It passes straight down after a quarter of its period, which for a
    // swing of 90° is 1.18034 times that of a small one.
    let small =
        TAU * ((length * length / 3.0 + 0.25 * 0.25 / 12.0) / (GRAVITY * length / 2.0)).sqrt();
    let expected = 1.180_34 * small / 4.0;
    let step = 1.0 / 240.0;
    let mut last = 0.0;
    loop {
        motion.step(&loads, step).unwrap();
        let x = length + motion.displacement_at(end(20, 2))[0];
        if x < 0.0 {
            let at = motion.time() - step * x / (x - last);
            assert_within(at, expected, 0.01);
            break;
        }
        last = x;
        assert!(motion.time() < 2.0 * expected);
    }
}

#[test]
fn tied_parts_turn_together() {
    // Two bars tied over their shared square, hung from a pin and let go.
    let mut mesh = bar(4.0, 1.0, 8, 2);
    let (_, first) = mesh.append(&Mesh::mapped(8, 2, 0, |s, t| [3.0 + 4.0 * s, t - 0.5]));
    let locate = |first: usize, x: f64, y: f64| {
        let (a, b) = (x * 2.0, (y + 0.5) * 2.0);
        let (i, j) = ((a as usize).min(7), (b as usize).min(1));
        MaterialPoint {
            element: first + 2 * i + j,
            local: [2.0 * (a - i as f64) - 1.0, 2.0 * (b - j as f64) - 1.0],
        }
    };
    let ties = tie_square(
        1.0,
        2,
        [3.0, -0.5],
        |x, y| locate(0, x, y),
        |x, y| locate(first, x - 3.0, y),
    );
    let pin = node_at(&mesh, 0.0, 0.0);
    let mut model = free(mesh);
    model.supports = vec![(pin, Axis::X), (pin, Axis::Y)];
    model.ties = ties;
    let mut motion = motion(model, 0.002);
    let loads = weight(&motion);
    while motion.time() < 1.0 {
        motion.step(&loads, 1.0 / 120.0).unwrap();
    }
    // The angle from the pin to each bar's ends.
    let angle = |x: f64, at: MaterialPoint| {
        let [u, v] = motion.displacement_at(at);
        v.atan2(x + u)
    };
    let near = angle(4.0, locate(0, 4.0, 0.0));
    let far = angle(7.0, locate(first, 4.0, 0.0));
    assert!(near < -0.5 && near > -FRAC_PI_2, "{near}");
    assert_within(far, near, 2e-3);
}

#[test]
fn unusable_input_is_refused() {
    let model = || free(bar(1.0, 1.0, 1, 1));
    assert!(Motion::new(model(), &[], 0.0).is_err());
    assert!(Motion::new(model(), &[0.0], 0.0).is_err());
    assert!(Motion::new(model(), &[1.0], f64::NAN).is_err());
    let mut motion = Motion::new(model(), &[1.0], 0.0).unwrap();
    let loads = Loads::new(motion.model());
    assert!(motion.step(&loads, 0.0).is_err());
    assert_eq!(motion.rest(&weight(&motion)), Err(MotionError::NoRest));
}

/// A free bar set turning by a push up on one end and down on the other.
fn turning_bar(push: f64) -> Motion {
    let mut motion = motion(free(bar(4.0, 0.5, 8, 2)), 0.002);
    let mut loads = Loads::new(motion.model());
    for (element, x, force) in [(0, -1.0, -push), (14, 1.0, push)] {
        let at = MaterialPoint {
            element,
            local: [x, 0.0],
        };
        loads.point(motion.model(), at, [0.0, force]).unwrap();
    }
    for _ in 0..24 {
        motion.step(&loads, 1.0 / 120.0).unwrap();
    }
    motion
}

#[test]
fn a_fast_turning_piece_never_gains_spin_and_stays_cheap() {
    let mut motion = turning_bar(2e5);
    let nothing = Loads::new(motion.model());
    // Let the end of the push take effect, which takes a step or two.
    for _ in 0..24 {
        motion.step(&nothing, 1.0 / 120.0).unwrap();
    }
    let (start, before) = (momentum(&motion), motion.work());
    for _ in 0..1200 {
        motion.step(&nothing, 1.0 / 120.0).unwrap();
    }
    let end = momentum(&motion);
    let turning = |m: [f64; 3]| m[2] - 2.0 * m[1];
    // About 7 rad/s. The formula takes a little.
    let kept = turning(end) / turning(start);
    assert!((0.97..=1.0).contains(&kept), "{kept}");
    let work = motion.work();
    assert_eq!(work.steps - before.steps, 1200);
    assert!(work.factorisations - before.factorisations <= 2 * 1200);
}

#[test]
fn uneven_steps_follow_the_same_path_as_even_ones() {
    let swing = |steps: &[f64]| {
        let mesh = bar(5.0, 0.25, 20, 2);
        let pin = node_at(&mesh, 0.0, 0.0);
        let mut model = free(mesh);
        model.supports = vec![(pin, Axis::X), (pin, Axis::Y)];
        let mut motion = motion(model, 0.0);
        let loads = weight(&motion);
        for step in steps.iter().cycle().take(180 * steps.len()) {
            motion.step(&loads, *step).unwrap();
        }
        assert_within(motion.time(), 3.0, 1e-9);
        motion.displacement_at(end(20, 2))
    };
    let even = swing(&[1.0 / 120.0, 1.0 / 120.0]);
    // The last grows by more than the formula can take in one go.
    for ratio in [2.0, 5.0] {
        let short = 1.0 / 60.0 / (1.0 + ratio);
        let uneven = swing(&[short, ratio * short]);
        // The bar is 5 m long and its end has travelled about 13 m.
        let apart = (uneven[0] - even[0]).hypot(uneven[1] - even[1]);
        assert!(apart < 0.03, "{ratio}: {apart} m apart");
    }
}

#[test]
fn a_step_too_hard_to_solve_whole_is_cut_and_still_takes_its_full_time() {
    let mut motion = turning_bar(3e6);
    let nothing = Loads::new(motion.model());
    let (start, before) = (motion.time(), motion.work().steps);
    let middle = |m: &Motion| m.displacements()[node_at(&m.model().mesh, 2.0, 0.0)];
    let resting = middle(&motion);
    for _ in 0..20 {
        // Half a turn at a time.
        motion.step(&nothing, 0.15).unwrap();
    }
    assert!(motion.work().steps - before > 20);
    assert_within(motion.time() - start, 3.0, 1e-9);
    let moved = middle(&motion);
    assert!((moved[0] - resting[0]).hypot(moved[1] - resting[1]) < 0.05);
}

#[test]
fn a_failed_step_leaves_a_usable_structure() {
    let mut motion = motion(cantilever(10.0, 1.0, 20, 2), 0.0);
    let own = weight(&motion);
    motion.rest(&own).unwrap();
    let droop = motion.displacement_at(end(20, 2))[1];
    let absurd = end_load(&motion, 20, 2, [0.0, -1e18]);
    let failed = motion.step(&absurd, 1.0 / 120.0);
    assert_eq!(failed, Err(MotionError::Stuck));
    let at = motion.time();
    motion.step(&own, 1.0 / 120.0).unwrap();
    assert_within(motion.time() - at, 1.0 / 120.0, 1e-9);
    motion.rest(&own).unwrap();
    assert_within(motion.displacement_at(end(20, 2))[1], droop, 1e-6);
}

#[test]
fn what_would_fall_over_cannot_rest() {
    // A post standing on one pinned node.
    for (cells, height) in [(1, 1.0), (2, 2.0), (4, 5.0), (8, 10.0)] {
        let mesh = Mesh::mapped(4 * cells, cells, 0, |s, t| [0.5 - t, height * s]);
        let pin = node_at(&mesh, if cells == 1 { 0.5 } else { 0.0 }, 0.0);
        let mut model = free(mesh);
        model.supports = vec![(pin, Axis::X), (pin, Axis::Y)];
        let mut motion = motion(model, 0.0);
        let own = weight(&motion);
        assert_eq!(motion.rest(&own), Err(MotionError::NoRest));
        assert!(motion.displacements().iter().all(|u| *u == [0.0; 2]));
    }
}

#[test]
fn a_perfectly_straight_column_cannot_rest_past_its_buckling_load() {
    let (length, height, along) = (10.0, 0.2f64, 50);
    let critical = PI * PI * E * height.powi(3) / 12.0 / (4.0 * length * length);
    let mut motion = motion(cantilever(length, height, along, 2), 0.0);
    // Raised little by little, so that each change is small.
    let mut held = |share: f64| {
        let load = end_load(&motion, along, 2, [-share * critical, 0.0]);
        motion.rest(&load)
    };
    for share in [0.5, 0.9, 0.99, 0.997] {
        held(share).unwrap();
    }
    assert_eq!(held(1.003), Err(MotionError::NoRest));
}

#[test]
fn a_standing_structure_keeps_its_factorisation() {
    let mut motion = motion(cantilever(10.0, 0.5, 20, 2), 0.002);
    let own = weight(&motion);
    motion.rest(&own).unwrap();
    let before = motion.work().factorisations;
    for _ in 0..240 {
        motion.step(&own, 1.0 / 120.0).unwrap();
    }
    // One for the first step, which has no past, and one for the rest.
    assert_eq!(motion.work().factorisations - before, 2);
}
