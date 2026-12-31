//! Giving way before breaking, against known results. Each test states its tolerance.

mod support;

use bh_fea::{Axis, FeaError, Loads, MaterialPoint, Mesh, Model, Motion, Strength, Vec2, Yielding};
use support::*;

const DENSITY: f64 = 7850.0;
const LIMIT: f64 = 250e6;
const UNBREAKABLE: Strength = Strength {
    tension: f64::INFINITY,
    compression: f64::INFINITY,
};

#[track_caller]
fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = actual / expected - 1.0;
    assert!(
        error.abs() <= tolerance,
        "expected {expected:e}, got {actual:e}: off by {:.3}%",
        100.0 * error
    );
}

/// Free to get thinner, and held along x at its left end.
fn bar_in_tension(yielding: Yielding) -> Motion {
    let mesh = bar(LENGTH, 0.5, 20, 2);
    let mut supports: Vec<_> = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .map(|n| (n, Axis::X))
        .collect();
    supports.push((node_at(&mesh, 0.0, 0.0), Axis::Y));
    motion(mesh, supports, yielding)
}

const LENGTH: f64 = 10.0;

fn motion(mesh: Mesh, supports: Vec<(usize, Axis)>, yielding: Yielding) -> Motion {
    let model = Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    };
    let mut motion = Motion::new(model, &[DENSITY], 0.002).unwrap();
    motion.set_yielding(0, yielding).unwrap();
    motion
}

/// An even force over the right end of a bar.
fn end_force(motion: &Motion, along: usize, across: usize, force: Vec2) -> Loads {
    let mut loads = Loads::new(motion.model());
    for j in 0..across {
        for local in [[1.0, -0.577_350_3], [1.0, 0.577_350_3]] {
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

fn end(motion: &Motion) -> Vec2 {
    motion.displacements()[node_at(&motion.model().mesh, LENGTH, 0.0)]
}

#[test]
fn a_bar_stretches_past_its_limit_and_stays_stretched() {
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E / 100.0,
        stretch: 1.0,
    };
    let mut motion = bar_in_tension(yielding);
    let stress = 1.1 * LIMIT;
    let lasting = (stress - LIMIT) / yielding.hardening;
    // Stress is measured on the bar as it was, and strain as half the change in squared length.
    let longer = |strain: f64| (1.0 + 2.0 * strain).sqrt();
    let stretched = longer(lasting + stress / E);
    let pull = end_force(&motion, 20, 2, [stress * 0.5 * stretched, 0.0]);
    motion.rest(&pull).unwrap();
    assert_within(end(&motion)[0], LENGTH * (stretched - 1.0), 1e-4);

    motion.rest(&Loads::new(motion.model())).unwrap();
    assert_within(end(&motion)[0], LENGTH * (longer(lasting) - 1.0), 1e-4);
    assert!(motion.nodal_stresses(20)[0].von_mises() < 0.01 * LIMIT);
}

#[test]
fn a_cantilever_droops_further_as_yielding_spreads_through_its_root() {
    // Elastic up to its limit and flat beyond, with a load at the end. From Prager and Hodge,
    // "Theory of Perfectly Plastic Solids", 1951.
    let (height, along, across) = (0.5, 80, 4);
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E * 1e-4,
        stretch: 1.0,
    };
    let start = || {
        let mesh = bar(LENGTH, height, along, across);
        let supports = (0..mesh.nodes.len())
            .filter(|&n| mesh.nodes[n][0] == 0.0)
            .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
            .collect();
        motion(mesh, supports, yielding)
    };
    let first = LIMIT * height * height / (6.0 * LENGTH);
    let droop = |share: f64| {
        let mut motion = start();
        let load = end_force(&motion, along, across, [0.0, -share * first]);
        motion.rest(&load).map(|()| -end(&motion)[1])
    };
    let elastic = droop(0.5).unwrap() / 0.5;
    for share in [1.1, 1.25, 1.4f64] {
        let expected = (5.0 - (3.0 + share) * (3.0 - 2.0 * share).sqrt()) / (share * share);
        assert_within(droop(share).unwrap() / elastic, expected, 0.04);
    }
    // Beyond 1.5 times the first yield the whole root has given way.
    assert!(droop(1.6).is_err() || droop(1.6).unwrap() > 5.0 * elastic);
}

#[test]
fn a_part_breaks_when_it_has_stretched_too_far_and_not_before() {
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E / 100.0,
        stretch: 0.05,
    };
    let mut motion = bar_in_tension(yielding);
    for (stretch, breaks) in [(0.04, 0), (0.055, 1)] {
        // Its material stress. The force is larger, because force is measured on the bar as it
        // is now and this stress on the bar as it was.
        let stress = LIMIT + stretch * yielding.hardening;
        let pull = end_force(&motion, 20, 2, [stress * 0.5 * (1.0 + stretch), 0.0]);
        motion.rest(&pull).unwrap();
        // Far beyond the strength that a brittle part would have.
        assert_eq!(motion.crack(&[UNBREAKABLE]), Ok(breaks), "{stretch}");
    }
}

#[test]
fn unusable_yielding_is_refused() {
    let good = Yielding {
        stress: LIMIT,
        hardening: 1e9,
        stretch: 0.1,
    };
    let mut motion = bar_in_tension(good);
    assert_eq!(
        motion.set_yielding(1, good),
        Err(FeaError::MissingReference)
    );
    for bad in [
        Yielding {
            stress: 0.0,
            ..good
        },
        Yielding {
            hardening: 0.0,
            ..good
        },
        Yielding {
            stretch: f64::NAN,
            ..good
        },
    ] {
        assert_eq!(motion.set_yielding(0, bad), Err(FeaError::InvalidNumber));
    }
}

#[test]
fn a_part_stretched_evenly_breaks_once_when_the_pull_goes() {
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E / 100.0,
        stretch: 0.05,
    };
    let mut motion = bar_in_tension(yielding);
    let stress = LIMIT + 0.055 * yielding.hardening;
    let pull = end_force(&motion, 20, 2, [stress * 0.5 * 1.055, 0.0]);
    motion.rest(&pull).unwrap();
    // Every part of it is past its limit of stretch. A side or two breaks it right through.
    let mut broken = motion.crack(&[UNBREAKABLE]).unwrap();
    for _ in 0..120 {
        let nothing = Loads::new(motion.model());
        motion.step(&nothing, 1.0 / 120.0).unwrap();
        broken += motion.crack(&[UNBREAKABLE]).unwrap();
    }
    assert!((1..=2).contains(&broken), "{broken}");
}

#[test]
fn a_bent_part_breaks_where_it_has_stretched_the_most() {
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E / 100.0,
        stretch: 0.02,
    };
    let mesh = bar(LENGTH, 0.5, 40, 2);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let mut motion = motion(mesh, supports, yielding);
    let built = motion.model().mesh.nodes.len();
    let first = LIMIT * 0.25 / (6.0 * LENGTH);
    for step in 1..600 {
        let load = [0.0, -0.01 * f64::from(step) * first];
        motion.rest(&end_force(&motion, 40, 2, load)).unwrap();
        if motion.crack(&[UNBREAKABLE]).unwrap() > 0 {
            break;
        }
    }
    // One element from the end that is held, at an edge and not in the middle.
    let mesh = &motion.model().mesh;
    assert!(mesh.nodes.len() > built, "it never broke");
    let opened = &mesh.nodes[built..];
    assert!(opened.iter().all(|p| p[0] <= 0.5), "{opened:?}");
    assert!(
        opened
            .iter()
            .any(|p| p[1].abs() == 0.25 || p[1] == 0.5 || p[1] == 0.0)
    );
}

#[test]
fn stress_never_shows_more_than_the_material_can_carry() {
    let yielding = Yielding {
        stress: LIMIT,
        hardening: E / 100.0,
        stretch: 1.0,
    };
    let mesh = bar(LENGTH, 0.5, 40, 2);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let mut motion = motion(mesh, supports, yielding);
    let first = LIMIT * 0.25 / (6.0 * LENGTH);
    let load = end_force(&motion, 40, 2, [0.0, -1.45 * first]);
    motion.rest(&load).unwrap();
    let worst = (motion.average_stresses().iter()).fold(0.0, |a: f64, s| a.max(s.von_mises()));
    // The edge strain is under 1.5% here, which hardens it by less than an eighth.
    assert!((1.0..1.12).contains(&(worst / LIMIT)), "{}", worst / LIMIT);
}
