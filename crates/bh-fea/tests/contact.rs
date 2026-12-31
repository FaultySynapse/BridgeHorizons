//! Parts that push each other but are not joined.

mod support;

use bh_fea::{
    Axis, Contact, FeaError, Loads, MaterialPoint, Mesh, Model, Motion, MotionError, Side, Solver,
    Vec2,
};
use support::*;

const GRAVITY: f64 = 9.81;
const DENSITY: f64 = 7850.0;
const STEP: f64 = 1.0 / 120.0;
/// Newtons for each cubic metre of steel.
const WEIGHT: f64 = DENSITY * GRAVITY;

/// A place in a grid of elements that begins at `first`, both in [0, 1].
fn within(first: usize, [along, across]: [usize; 2], [s, t]: Vec2) -> MaterialPoint {
    let (a, b) = (s * along as f64, t * across as f64);
    let (i, j) = ((a as usize).min(along - 1), (b as usize).min(across - 1));
    MaterialPoint {
        element: first + i * across + j,
        local: [2.0 * (a - i as f64) - 1.0, 2.0 * (b - j as f64) - 1.0],
    }
}

/// A block 2 m long and 1 m high on a track 12 m long, which slopes down to the right.
struct Slope {
    model: Model,
    angle: f64,
    block: usize,
}

impl Slope {
    /// The block starts 1 m along.
    fn new(angle: f64) -> Self {
        let (sin, cos) = angle.sin_cos();
        let turn = |x: f64, y: f64| [x * cos + y * sin, y * cos - x * sin];
        let mut mesh = Mesh::mapped(24, 2, 0, |s, t| turn(12.0 * s, t - 1.0));
        let supports = (0..mesh.nodes.len())
            .filter(|&n| {
                let [x, y] = mesh.nodes[n];
                (x * sin + y * cos + 1.0).abs() < 1e-9
            })
            .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
            .collect();
        let (_, block) = mesh.append(&Mesh::mapped(4, 2, 0, |s, t| turn(1.0 + 2.0 * s, t)));
        let points = (0..13)
            .map(|i| within(block, [4, 2], [f64::from(i) / 12.0, 0.0]))
            .collect();
        // Anticlockwise around the track, so from right to left.
        let line = (0..24).rev().map(|i| (2 * i + 1, Side::Top)).collect();
        let contact = Contact {
            points,
            line,
            is_closed: false,
            stiffness: 10.0 * E,
        };
        let model = Model {
            mesh,
            sections: vec![steel(1.0)],
            supports,
            ties: vec![],
            contacts: vec![contact],
            rollers: vec![],
            bonds: vec![],
            cables: vec![],
        };
        Self {
            model,
            angle,
            block,
        }
    }

    fn motion(&self) -> Motion {
        Motion::new(self.model.clone(), &[DENSITY], 0.002).unwrap()
    }

    fn weight(&self) -> Loads {
        let mut loads = Loads::new(&self.model);
        loads.body(&self.model, |_| [0.0, -WEIGHT]).unwrap();
        loads
    }

    /// How far the middle of the block has moved along the slope, and away from it.
    fn moved(&self, motion: &Motion) -> Vec2 {
        let [x, y] = motion.displacement_at(within(self.block, [4, 2], [0.5, 0.5]));
        let (sin, cos) = self.angle.sin_cos();
        [x * cos - y * sin, x * sin + y * cos]
    }

    fn push(motion: &Motion) -> f64 {
        let forces = motion.pushes().into_iter().map(|push| push.force);
        forces.map(|[x, y]| x.hypot(y)).sum()
    }
}

#[test]
fn a_block_slides_down_a_slope_and_falls_off_its_end() {
    let slope = Slope::new(0.35);
    let mut motion = slope.motion();
    let weight = slope.weight();
    let (sin, cos) = slope.angle.sin_cos();
    let mut pushes = Vec::new();
    for step in 1..=360 {
        motion.step(&weight, STEP).unwrap();
        let [along, off] = slope.moved(&motion);
        // Its front reaches the end after 9 m, and its middle after 10 m.
        if along < 9.0 {
            let time = step as f64 * STEP;
            let expected = GRAVITY * sin * time * time / 2.0;
            // The first step is of the first order, which shows at the start.
            assert!((along - expected).abs() < 1e-3, "{along} not {expected}");
            assert!(off.abs() < 1e-3, "{off} off the slope at {along}");
            // It rocks a little where points pass from one element to the next.
            let push = Slope::push(&motion) / (2.0 * WEIGHT * cos);
            assert!((push - 1.0).abs() < 0.2, "{push} of its weight at {along}");
            pushes.push(push);
        }
    }
    let mean = pushes.iter().sum::<f64>() / pushes.len() as f64;
    assert!((mean - 1.0).abs() < 0.01, "{mean} of its weight");
    let [along, off] = slope.moved(&motion);
    assert!(along > 11.0 && off < -0.5, "{along}, {off}");
    assert!(motion.pushes().is_empty());
}

#[test]
fn a_block_that_lies_still_costs_little_to_follow() {
    let slope = Slope::new(0.0);
    let mut motion = slope.motion();
    let mut follow = |steps: usize| {
        for _ in 0..steps {
            motion.step(&slope.weight(), STEP).unwrap();
        }
        motion.work().factorisations
    };
    // It sinks in a little first.
    let before = follow(60);
    assert!(follow(120) - before <= 5);
}

#[test]
fn a_thrown_block_lands_and_comes_to_rest() {
    let slope = Slope::new(0.0);
    let mut motion = slope.motion();
    let weight = slope.weight();
    // Pushed up with twice its weight for a while.
    let mut up = Loads::new(&slope.model);
    up.add(&weight, 1.0).unwrap();
    let middle = within(slope.block, [4, 2], [0.5, 0.5]);
    up.point(&slope.model, middle, [0.0, 6.0 * WEIGHT]).unwrap();
    for _ in 0..30 {
        motion.step(&up, STEP).unwrap();
    }
    assert!(motion.pushes().is_empty());
    let mut highest = 0.0f64;
    // It bounces for a while.
    for _ in 0..1800 {
        motion.step(&weight, STEP).unwrap();
        highest = highest.max(slope.moved(&motion)[1]);
    }
    // Twice gravity upwards for a quarter of a second, and then thrown.
    let (speed, height) = (GRAVITY * 2.0 * 0.25, GRAVITY * 2.0 * 0.25f64.powi(2) / 2.0);
    let expected = height + speed * speed / (2.0 * GRAVITY);
    assert!(
        (highest / expected - 1.0).abs() < 0.04,
        "{highest} not {expected}"
    );
    assert!(slope.moved(&motion)[1].abs() < 1e-3);
    let push = Slope::push(&motion) / (2.0 * WEIGHT);
    assert!((push - 1.0).abs() < 1e-3, "{push}");
}

#[test]
fn a_block_rests_on_a_level_track_and_not_on_a_slope() {
    let level = Slope::new(0.0);
    // Nothing stops it from sliding.
    assert_eq!(
        level.motion().rest(&level.weight()),
        Err(MotionError::NoRest)
    );
    // Held along the track at one place, it stays.
    let mut held = level.model.clone();
    let side = node_at(&held.mesh, 3.0, 0.5);
    held.supports.push((side, Axis::X));
    let mut motion = Motion::new(held, &[DENSITY], 0.002).unwrap();
    motion.rest(&level.weight()).unwrap();
    assert!((Slope::push(&motion) / (2.0 * WEIGHT) - 1.0).abs() < 1e-4);
}

/// A beam 8 m long and 1 m high, whose left 5 m rest on a block.
fn overhanging(across: usize) -> (Model, usize) {
    let mut mesh = Mesh::mapped(6 * across, across, 0, |s, t| [6.0 * s, t - 1.0]);
    let mut supports: Vec<(usize, Axis)> = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][1] == -1.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let (_, beam) = mesh.append(&Mesh::mapped(8 * across, across, 0, |s, t| {
        [1.0 + 8.0 * s, t]
    }));
    supports.push((node_at(&mesh, 9.0, 0.5), Axis::X));
    let count = 15 * across;
    let points = (0..=count)
        .map(|i| 5.0 * i as f64 / count as f64)
        .map(|x| within(beam, [8 * across, across], [x / 8.0, 0.0]))
        .collect();
    let line = (0..6 * across)
        .rev()
        .map(|i| (i * across + across - 1, Side::Top))
        .collect();
    let contact = Contact {
        points,
        line,
        is_closed: false,
        stiffness: 100.0 * E * 5.0 / count as f64,
    };
    let model = Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![contact],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    };
    (model, beam)
}

#[test]
fn a_beam_lifts_off_its_seat_and_tips_over_when_statics_says() {
    for across in [2, 4] {
        let (model, beam) = overhanging(across);
        let solver = Solver::new(model).unwrap();
        let model = solver.model();
        let mut own = Loads::new(model);
        own.body(model, |e| [0.0, if e >= beam { -WEIGHT } else { 0.0 }])
            .unwrap();
        // The beam's middle is 1 m inside the edge of the block, and the load 3 m outside.
        let limit = 8.0 * WEIGHT / 3.0;
        for (share, touching) in [(0.0, 5.0), (0.5, 5.0), (0.99, 1.0)] {
            let mut loads = own.clone();
            let tip = within(beam, [8 * across, across], [1.0, 1.0]);
            loads.point(model, tip, [0.0, -share * limit]).unwrap();
            let solution = solver.solve(&loads).unwrap();
            let pushes = solver.pushes(&solution);
            assert!(pushes.iter().all(|push| push.force[1] > 0.0));
            // They carry all of it, and balance it about the edge of the block.
            let total: f64 = pushes.iter().map(|push| push.force[1]).sum();
            let expected = 8.0 * WEIGHT + share * limit;
            assert!(
                (total / expected - 1.0).abs() < 1e-7,
                "{total} not {expected}"
            );
            let places = pushes.iter().map(|push| {
                let at = push.at[0];
                6.0 - model.mesh.position(at.element, at.local)[0]
            });
            let moment: f64 = (places.clone().zip(&pushes))
                .map(|(x, push)| x * push.force[1])
                .sum();
            let expected = 8.0 * WEIGHT * (1.0 - share);
            assert!((moment - expected).abs() < 1e-6 * 8.0 * WEIGHT, "{moment}");
            let reach = places.fold(0.0, f64::max);
            assert!(reach <= touching + 1e-9, "{reach} m still touch at {share}");
            // The ground takes the same.
            let reactions: f64 = (model.supports.iter())
                .zip(solver.reactions(&solution, &loads))
                .filter(|((_, axis), _)| *axis == Axis::Y)
                .map(|(_, force)| force)
                .sum();
            assert!((reactions / total - 1.0).abs() < 1e-7);
        }
        let mut loads = own.clone();
        let tip = within(beam, [8 * across, across], [1.0, 1.0]);
        loads.point(model, tip, [0.0, -1.01 * limit]).unwrap();
        let Err(FeaError::Unstable { node }) = solver.solve(&loads) else {
            panic!("it stands with {across} elements across");
        };
        assert!(
            model.mesh.elements[beam..]
                .iter()
                .any(|e| e.nodes.contains(&node))
        );
        // The solver can still be used.
        assert!(solver.solve(&own).is_ok());
    }
}

/// A bar 5 m long around a round peg at its left end, in the middle of its first 2 m.
fn hung(count: usize) -> Model {
    const RADIUS: f64 = 0.3;
    // The peg's outside is on the right of a walk around it that goes anticlockwise.
    let rim = |s: f64, t: f64| {
        let (sin, cos) = (-s * std::f64::consts::TAU).sin_cos();
        let r = RADIUS * (0.5 + 0.5 * t);
        [r * cos, r * sin]
    };
    let mut mesh = Mesh::mapped(16, 1, 0, rim);
    let supports = (0..mesh.nodes.len())
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let (_, bar) = mesh.append(&Mesh::mapped(12, 2, 0, |s, t| [6.0 * s - 1.0, t - 0.5]));
    let points = (0..count)
        .map(|i| (i as f64 + 0.5) / count as f64 * std::f64::consts::TAU)
        .map(|angle| [RADIUS * angle.cos(), RADIUS * angle.sin()])
        .map(|[x, y]| within(bar, [12, 2], [(x + 1.0) / 6.0, y + 0.5]))
        .collect();
    let contact = Contact {
        points,
        line: (0..16).rev().map(|i| (i, Side::Top)).collect(),
        is_closed: true,
        stiffness: 100.0 * E / count as f64,
    };
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![contact],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    }
}

#[test]
fn a_bar_around_a_peg_swings_as_from_a_hinge() {
    let model = hung(16);
    let mut motion = Motion::new(model.clone(), &[DENSITY], 0.0).unwrap();
    let mut weight = Loads::new(&model);
    weight.body(&model, |_| [0.0, -WEIGHT]).unwrap();
    assert_eq!(motion.rest(&weight), Err(MotionError::NoRest));
    let end = within(16, [12, 2], [1.0, 0.5]);
    let peg = within(16, [12, 2], [1.0 / 6.0, 0.5]);
    // A rigid bar let go level, about a point 2 m from its middle.
    let (arm, turning) = (2.0, (36.0 + 1.0) / 12.0 + 4.0);
    let (mut angle, mut speed) = (0.0f64, 0.0f64);
    let mut furthest = 0.0f64;
    for _ in 0..240 {
        motion.step(&weight, STEP).unwrap();
        for _ in 0..100 {
            speed += GRAVITY * arm / turning * angle.cos() * STEP / 100.0;
            angle += speed * STEP / 100.0;
        }
        let [x, y] = motion.displacement_at(end);
        furthest = furthest.max((x + 5.0 - 5.0 * angle.cos()).hypot(y + 5.0 * angle.sin()));
        let [x, y] = motion.displacement_at(peg);
        assert!(x.hypot(y) < 1e-3, "it left the peg by {x}, {y}");
    }
    // It has gone through the bottom and up the other side.
    assert!(angle > 2.0 && furthest < 0.05, "{furthest} off at {angle}");
    // A factorisation from before it turned would only be in the way.
    let work = motion.work().factorisations;
    assert!(work <= 2 * 240, "{work} factorisations");
}

#[test]
fn contacts_that_make_no_sense_are_refused() {
    let refused = |change: fn(&mut Contact)| {
        let mut model = hung(16);
        change(&mut model.contacts[0]);
        Solver::new(model).err()
    };
    assert_eq!(
        refused(|c| c.stiffness = 0.0),
        Some(FeaError::InvalidNumber)
    );
    assert_eq!(
        refused(|c| c.stiffness = f64::NAN),
        Some(FeaError::InvalidNumber)
    );
    assert_eq!(
        refused(|c| c.line.clear()),
        Some(FeaError::MissingReference)
    );
    assert_eq!(
        refused(|c| c.line[3].0 = 900),
        Some(FeaError::MissingReference)
    );
    assert_eq!(
        refused(|c| c.points[3].element = 900),
        Some(FeaError::MissingReference)
    );
    assert!(
        matches!(refused(|_| {}), Some(FeaError::Unstable { .. })),
        "it can turn"
    );
}

#[test]
fn a_block_flies_past_a_sharp_corner_untouched() {
    // The right end leans in below, and the block starts on the top, just before the corner.
    for (lean, up) in [(0.3, 2.0), (0.3, 5.0), (0.1, 2.0), (0.0, 2.0), (-0.3, 2.0)] {
        let mut mesh = Mesh::mapped(4, 2, 0, |s, t| [2.0 * s - lean * s * (1.0 - t), t - 1.0]);
        let supports = (0..mesh.nodes.len())
            .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
            .collect();
        let (_, block) = mesh.append(&Mesh::mapped(1, 1, 0, |s, t| [1.55 + 0.2 * s, 0.2 * t]));
        let line = [6, 7].map(|e| (e, Side::Right)).into_iter();
        let contact = Contact {
            points: [0.0, 1.0].map(|s| within(block, [1, 1], [s, 0.0])).to_vec(),
            line: line.chain([7, 5, 3, 1].map(|e| (e, Side::Top))).collect(),
            is_closed: false,
            stiffness: 10.0 * E,
        };
        let model = Model {
            mesh,
            sections: vec![steel(1.0)],
            supports,
            ties: vec![],
            contacts: vec![contact],
            rollers: vec![],
            bonds: vec![],
            cables: vec![],
        };
        let mut motion = Motion::new(model.clone(), &[DENSITY], 0.002).unwrap();
        let middle = within(block, [1, 1], [0.5, 0.5]);
        let mass = DENSITY * 0.04;
        let mut throw = Loads::new(&model);
        throw
            .point(&model, middle, [20.0 * mass, up * mass])
            .unwrap();
        for step in 0..80 {
            let nothing = Loads::new(&model);
            let loads = if step < 10 { &throw } else { &nothing };
            motion.step(loads, STEP).unwrap();
        }
        // Ten steps of the push, as if nothing else were there.
        let [x, y] = motion.velocity_at(middle);
        let expected = [20.0, up].map(|a| a * 10.0 * STEP);
        let error = (x - expected[0]).hypot(y - expected[1]) / expected[0];
        assert!(error < 0.1, "{x}, {y} at a lean of {lean}");
    }
}

/// A beam held by its left end, with one point near the other end on a block.
fn resting(length: f64, depth: f64) -> (Model, usize) {
    let mut mesh = Mesh::mapped(1, 1, 0, |s, t| [length - 1.0 + s, t - 1.0]);
    let mut supports: Vec<(usize, Axis)> = (0..mesh.nodes.len())
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let along = (2.0 * length / depth) as usize;
    let (nodes, bar) = mesh.append(&Mesh::mapped(along, 2, 0, |s, t| [length * s, depth * t]));
    let left = (nodes..mesh.nodes.len()).filter(|&n| mesh.nodes[n][0] == 0.0);
    supports.extend(left.flat_map(|n| [(n, Axis::X), (n, Axis::Y)]));
    let contact = Contact {
        points: vec![within(bar, [along, 2], [1.0 - 0.5 / length, 0.0])],
        line: vec![(0, Side::Top)],
        is_closed: false,
        stiffness: 100.0 * E,
    };
    let model = Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![contact],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    };
    (model, bar)
}

#[test]
fn a_flexible_beam_may_lift_off_far_and_still_stand() {
    for (length, depth) in [(10.0, 1.0), (40.0, 1.0), (10.0, 0.2)] {
        let (model, bar) = resting(length, depth);
        let solver = Solver::new(model).unwrap();
        let along = (2.0 * length / depth) as usize;
        let tip = within(bar, [along, 2], [1.0, 0.5]);
        let mut loads = Loads::new(solver.model());
        loads.point(solver.model(), tip, [0.0, 1e5]).unwrap();
        let solution = solver.solve(&loads).unwrap();
        let expected = 1e5 * length.powi(3) / (3.0 * E * depth.powi(3) / 12.0);
        let lift = solver.displacement_at(&solution, tip)[1];
        assert!(
            (lift / expected - 1.0).abs() < 0.02,
            "{lift} not {expected}"
        );
        assert!(solver.pushes(&solution).is_empty());
    }
}

#[test]
fn a_part_that_has_lifted_off_its_seat_comes_to_rest_there() {
    // Its seat is far stiffer than the beam, so counting it still would hardly let the beam move.
    let (length, depth) = (10.0, 1.0);
    let (model, bar) = resting(length, depth);
    let tip = within(bar, [20, 2], [1.0, 0.5]);
    let mut loads = Loads::new(&model);
    loads.point(&model, tip, [0.0, 1e7]).unwrap();
    let mut motion = Motion::new(model, &[DENSITY], 0.0).unwrap();
    motion.rest(&loads).unwrap();
    let expected = 1e7 * length.powi(3) / (3.0 * E * depth.powi(3) / 12.0);
    let lift = motion.displacement_at(tip)[1];
    assert!(
        (lift / expected - 1.0).abs() < 0.02,
        "{lift} not {expected}"
    );
}

#[test]
fn a_beam_rests_on_its_seat_when_statics_says_and_then_stays() {
    // It weighs this much around x = 5, and its seat goes from 1 to 6.
    let weight = 8.0 * WEIGHT;
    for (across, at) in [1, 2, 3]
        .map(|n| [0.0, 0.1, 0.3, 0.6, 1.0].map(|at| (n, at)))
        .concat()
    {
        for newtons in [-1e8, -1e7, -1e6, -3e5, 3e5, 1e6, 1e7] {
            let (model, bar) = overhanging(across);
            let place = within(bar, [8 * across, across], [at, 0.5]);
            let mut loads = Loads::new(&model);
            loads.body(&model, |_| [0.0, -WEIGHT]).unwrap();
            loads.point(&model, place, [0.0, newtons]).unwrap();
            let mut motion = Motion::new(model, &[DENSITY], 0.0).unwrap();
            let push = weight - newtons;
            let middle = (5.0 * weight - (1.0 + 8.0 * at) * newtons) / push;
            let stands = push > 0.0 && (1.0..6.0).contains(&middle);
            let case = format!("{newtons} N at {at}, {across} across");
            assert_eq!(motion.rest(&loads).is_ok(), stands, "{case}");
            if stands {
                let before = motion.displacement_at(place)[1];
                for _ in 0..4 {
                    motion.step(&loads, STEP).unwrap();
                }
                let moved = motion.displacement_at(place)[1] - before;
                assert!(moved.abs() < 1e-6, "{case}: {moved}");
            }
        }
    }
}

#[test]
fn a_light_part_that_lifts_off_is_found_beside_a_heavy_load() {
    let (mut model, bar) = overhanging(2);
    // Beside the beam, a small block on the same seat.
    let (_, block) = (model.mesh).append(&Mesh::mapped(1, 1, 0, |s, t| [0.2 + 0.5 * s, 0.5 * t]));
    let side = node_at(&model.mesh, 0.2, 0.25);
    model.supports.push((side, Axis::X));
    let mut contact = model.contacts[0].clone();
    contact.points = [0.0, 0.5, 1.0]
        .map(|s| within(block, [1, 1], [s, 0.0]))
        .to_vec();
    model.contacts.push(contact);
    let solver = Solver::new(model).unwrap();
    let model = solver.model();
    let solve = |newtons: f64| {
        let mut loads = Loads::new(model);
        loads
            .point(model, within(bar, [16, 2], [0.3, 1.0]), [0.0, -1e7])
            .unwrap();
        loads
            .point(model, within(block, [1, 1], [0.5, 0.5]), [0.0, newtons])
            .unwrap();
        solver.solve(&loads)
    };
    assert!(solve(-10.0).is_ok());
    let Err(FeaError::Unstable { node }) = solve(10.0) else {
        panic!("it floats");
    };
    assert!(model.mesh.elements[block].nodes.contains(&node));
}

#[test]
fn an_answer_that_moves_further_than_the_structure_is_large_is_refused() {
    let (length, depth) = (10.0, 0.2);
    let (model, bar) = resting(length, depth);
    let solver = Solver::new(model).unwrap();
    let tip = within(bar, [100, 2], [1.0, 0.5]);
    let mut loads = Loads::new(solver.model());
    let bends = 3.0 * E * depth.powi(3) / 12.0 / length.powi(3);
    loads
        .point(solver.model(), tip, [0.0, 2.0 * length * bends])
        .unwrap();
    let refused = solver.solve(&loads);
    assert!(matches!(refused, Err(FeaError::Unstable { .. })));
}

#[test]
fn a_speed_that_nothing_could_reach_is_refused() {
    let slope = Slope::new(0.35);
    let mut motion = slope.motion();
    let mut loads = slope.weight();
    // Even the shortest step would add many times the speed of sound.
    loads.body(motion.model(), |_| [0.0, 1e18]).unwrap();
    assert_eq!(motion.step(&loads, STEP), Err(MotionError::Stuck));
    assert_eq!(slope.moved(&motion), [0.0, 0.0]);
}

/// A peg that lies loose in a groove, with a load on it.
#[test]
fn a_loose_peg_in_a_groove_rests_once_it_is_a_roller() {
    const RADIUS: f64 = 0.3;
    // A disc of one square element with bulging sides, on two slopes at right angles.
    let peg = |s: f64, t: f64| {
        let [x, y] = [2.0 * s - 1.0, 2.0 * t - 1.0];
        let scale = RADIUS / x.hypot(y).max(1e-9);
        [x * scale, y * scale]
    };
    let mut mesh = Mesh::mapped(1, 1, 0, peg);
    let slope = |side: f64| {
        move |s: f64, t: f64| {
            // Along the slope and out of it, turned by 45 degrees.
            let [along, out] = [(s - 0.5) * 0.4, t - 1.0 - RADIUS];
            let half = 0.5f64.sqrt();
            [(along - side * out) * half, (side * along + out) * half]
        }
    };
    let mut supports = Vec::new();
    let mut contacts = Vec::new();
    for side in [1.0, -1.0] {
        let (nodes, element) = mesh.append(&Mesh::mapped(1, 1, 0, slope(side)));
        supports.extend((nodes..mesh.nodes.len()).flat_map(|n| [(n, Axis::X), (n, Axis::Y)]));
        contacts.push(Contact {
            points: vec![MaterialPoint {
                element: 0,
                // The bottom, the right, the top and the left are each a quarter of the way round.
                local: if side > 0.0 {
                    [1.0, -1.0]
                } else {
                    [-1.0, -1.0]
                },
            }],
            line: vec![(element, Side::Top)],
            is_closed: false,
            stiffness: E,
        });
    }
    let mut model = Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts,
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    };
    let loose = Solver::new(model.clone()).err();
    assert!(
        matches!(loose, Some(FeaError::Unstable { .. })),
        "{loose:?}"
    );
    model.rollers = vec![0];
    let mut weight = Loads::new(&model);
    weight
        .body(&model, |e| [0.0, if e == 0 { -WEIGHT } else { 0.0 }])
        .unwrap();
    let solver = Solver::new(model.clone()).unwrap();
    let solution = solver.solve(&weight).unwrap();
    let mut motion = Motion::new(model.clone(), &[DENSITY], 0.0).unwrap();
    motion.rest(&weight).unwrap();
    // Four bulges on a square. Each slope carries the weight over the square root of two.
    let half = 0.5f64.sqrt();
    let area = RADIUS * RADIUS * (2.0 + 16.0 / 3.0 * half * (1.0 - half));
    for pushes in [solver.pushes(&solution), motion.pushes()] {
        assert_eq!(pushes.len(), 2);
        for push in pushes {
            let share = push.force[0].hypot(push.force[1]) / (WEIGHT * area * half);
            assert!((share - 1.0).abs() < 1e-3, "{share}");
        }
    }
    model.rollers = vec![9];
    assert_eq!(Solver::new(model).err(), Some(FeaError::MissingReference));
}

#[test]
fn a_roller_spins_as_anything_else_once_it_moves() {
    let block = |rollers: Vec<usize>| {
        let model = Model {
            mesh: bar(1.0, 1.0, 1, 1),
            sections: vec![steel(1.0)],
            supports: vec![],
            ties: vec![],
            contacts: vec![],
            rollers,
            bonds: vec![],
            cables: vec![],
        };
        let mut off_centre = Loads::new(&model);
        (off_centre.point(
            &model,
            MaterialPoint {
                element: 0,
                local: [1.0, 0.0],
            },
            [0.0, WEIGHT],
        ))
        .unwrap();
        let mut motion = Motion::new(model, &[DENSITY], 0.0).unwrap();
        for _ in 0..60 {
            motion.step(&off_centre, 1.0 / 120.0).unwrap();
        }
        motion.displacements().to_vec()
    };
    assert_eq!(block(vec![0]), block(vec![]));
}
