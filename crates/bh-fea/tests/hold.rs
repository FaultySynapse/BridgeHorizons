//! Nodes that are held from outside, against a rigid block on springs.

use bh_fea::{FeaError, Hold, IsotropicElastic, Loads, Mesh, Model, Motion, Section, Slide, Vec2};

const DENSITY: f64 = 1000.0;
const GRAVITY: f64 = 10.0;
const STEP: f64 = 1.0 / 240.0;
/// Of a stiff block of 2 m by 1 m.
const MASS: f64 = 2000.0;

fn block() -> Motion {
    let mut model = Model {
        mesh: Mesh::mapped(2, 1, 0, |s, t| [2.0 * s, t]),
        ..Model::default()
    };
    model.sections.push(Section {
        material: IsotropicElastic::new(1e12, 0.3).unwrap(),
        thickness: 1.0,
    });
    Motion::new(model, &[DENSITY], 0.0).unwrap()
}

/// Holds its two lower corners where they were built.
fn by_its_feet(motion: &Motion, stiffness: f64, damping: f64) -> Vec<Hold> {
    let feet = [[0.0, 0.0], [2.0, 0.0]];
    (feet.iter())
        .map(|foot: &Vec2| Hold {
            node: (motion.model().mesh.nodes.iter())
                .position(|n| n == foot)
                .unwrap(),
            to: *foot,
            stiffness: stiffness / 2.0,
            damping: damping / 2.0,
            slide: None,
        })
        .collect()
}

fn fall(motion: &mut Motion, steps: usize) -> Vec<f64> {
    let mut weight = Loads::new(motion.model());
    (weight.body(motion.model(), |_| [0.0, -DENSITY * GRAVITY])).unwrap();
    (0..steps)
        .map(|_| {
            motion.step(&weight, STEP).unwrap();
            motion.displacements()[0][1]
        })
        .collect()
}

#[test]
fn a_held_block_swings_as_a_mass_on_a_spring_does() {
    let mut motion = block();
    // Once a second.
    let pace = std::f64::consts::TAU;
    let stiffness = MASS * pace * pace;
    let holds = by_its_feet(&motion, stiffness, 0.0);
    motion.set_holds(holds).unwrap();
    let sink = MASS * GRAVITY / stiffness;
    for (i, y) in fall(&mut motion, 240).into_iter().enumerate() {
        let time = (i + 1) as f64 * STEP;
        let expected = -sink * (1.0 - (pace * time).cos());
        assert!(
            (y - expected).abs() < 0.02 * sink,
            "at {time}: {y} not {expected}"
        );
    }
}

#[test]
fn a_damped_hold_lets_it_sink_in_and_stay() {
    let mut motion = block();
    let stiffness = MASS * 100.0;
    let damping = 2.0 * (stiffness * MASS).sqrt();
    let holds = by_its_feet(&motion, stiffness, damping);
    motion.set_holds(holds).unwrap();
    let sink = MASS * GRAVITY / stiffness;
    let fallen = fall(&mut motion, 480);
    // Without a swing it never goes past where it ends.
    assert!(fallen.iter().all(|&y| y > -1.001 * sink));
    assert!((fallen[479] / sink + 1.0).abs() < 1e-3);
}

#[test]
fn one_that_slides_holds_in_one_direction_only() {
    // On a slope of 3 in 4, with friction that takes off half of what pulls it down.
    let (normal, down) = ([0.6, 0.8], [0.8, -0.6]);
    let drag = MASS * GRAVITY * 0.3;
    let mut motion = block();
    let mut holds = by_its_feet(&motion, 1e7, 2.8e5);
    for hold in &mut holds {
        hold.slide = Some(Slide {
            normal,
            drag: down.map(|c| -c * drag / 2.0),
        });
    }
    motion.set_holds(holds).unwrap();
    fall(&mut motion, 240);
    // Without turning, since the block could tip, by its centre.
    let count = motion.displacements().len() as f64;
    let middle = [0, 1].map(|c| motion.displacements().iter().map(|u| u[c]).sum::<f64>() / count);
    let along = middle[0] * down[0] + middle[1] * down[1];
    assert!(
        (along / (0.3 * GRAVITY / 2.0) - 1.0).abs() < 0.02,
        "{along}"
    );
}

#[test]
fn what_is_held_can_change_at_any_moment() {
    let mut motion = block();
    let holds = by_its_feet(&motion, 1e6, 1e5);
    motion.set_holds(holds.clone()).unwrap();
    fall(&mut motion, 480);
    assert!(motion.velocities()[0][1].abs() < 1e-3);
    motion.set_holds(Vec::new()).unwrap();
    let start = motion.displacements()[0][1];
    let fallen = start - fall(&mut motion, 240)[239];
    assert!((fallen / (GRAVITY / 2.0) - 1.0).abs() < 0.01, "{fallen}");
    motion.set_holds(holds).unwrap();
    // It comes back up to where it is held.
    let end = fall(&mut motion, 480)[479];
    assert!((end - start).abs() < 1e-3, "{end} not {start}");
}

#[test]
fn a_hold_has_to_make_sense() {
    let mut motion = block();
    let hold = by_its_feet(&motion, 1.0, 1.0)[0];
    let nowhere = Hold { node: 999, ..hold };
    let broken = Hold {
        stiffness: f64::NAN,
        ..hold
    };
    assert_eq!(
        motion.set_holds(vec![nowhere]),
        Err(FeaError::MissingReference)
    );
    let slanted = Hold {
        slide: Some(Slide {
            normal: [1.0, 1.0],
            drag: [0.0; 2],
        }),
        ..hold
    };
    for holds in [vec![broken], vec![slanted], vec![hold, hold]] {
        assert_eq!(motion.set_holds(holds), Err(FeaError::InvalidNumber));
    }
}
