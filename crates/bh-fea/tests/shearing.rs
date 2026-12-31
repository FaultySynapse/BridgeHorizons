//! Ground that slides, against known results of soil mechanics. Each test states its tolerance.

mod support;

use bh_fea::{
    Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Motion, Section, Shearing, Side,
};
use support::*;

const STRENGTH: f64 = 50e3;
/// N/m³
const WEIGHT: f64 = 18e3;
const STEP: f64 = 1.0 / 120.0;
/// The hardening is small enough to add only a few percent while the ground has moved little.
const SHEARING: Shearing = Shearing {
    strength: STRENGTH,
    hardening: 0.05 * STRENGTH,
};

/// Clay with a level top at y = 0, in square elements. It is held underneath, kept from moving sideways
/// at x = 0 and, if `walled`, at the other end.
fn clay(width: f64, depth: f64, size: f64, walled: bool) -> Motion {
    let [along, across] = [width, depth].map(|length| (length / size).round() as usize);
    let mesh = Mesh::mapped(along, across, 0, |s, t| [width * s, depth * (t - 1.0)]);
    let mut supports = Vec::new();
    for (node, [x, y]) in mesh.nodes.iter().enumerate() {
        if *y == -depth {
            supports.extend([(node, Axis::X), (node, Axis::Y)]);
        } else if *x == 0.0 || (walled && *x == width) {
            supports.push((node, Axis::X));
        }
    }
    let section = Section {
        material: IsotropicElastic::in_plane_strain(20e6, 0.45).unwrap(),
        thickness: 1.0,
    };
    let model = Model {
        mesh,
        sections: vec![section],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    };
    let mut motion = Motion::new(model, &[WEIGHT / 9.81], 0.002).unwrap();
    motion.set_shearing(0, SHEARING).unwrap();
    motion
}

/// How far the ground at a place sinks under loads that come on over a second and stay for another.
fn sinks(motion: &mut Motion, [x, y]: [f64; 2], loads: impl Fn(&Model, f64) -> Loads) -> f64 {
    let node = node_at(&motion.model().mesh, x, y);
    let before = motion.displacements()[node][1];
    for step in 1..=240 {
        let loads = loads(motion.model(), (f64::from(step) * STEP).min(1.0));
        motion.step(&loads, STEP).unwrap();
    }
    before - motion.displacements()[node][1]
}

fn weight(model: &Model, per_volume: f64) -> Loads {
    let mut loads = Loads::new(model);
    loads.body(model, |_| [0.0, -per_volume]).unwrap();
    loads
}

#[test]
fn a_strip_footing_holds_until_prandtls_pressure() {
    // 2 + π times the strength, whatever the ground weighs, for a long strip on level clay. From Prandtl,
    // "Über die Härte plastischer Körper", 1920. Half of a strip 2 m wide. Within 4% where it
    // still holds, and a tenth above that it sinks an eighth of the strip's width.
    let (holds, gives) = (strip_sinks_at(0.96), strip_sinks_at(1.1));
    assert!(holds < 0.035, "sank {holds} m below its limit");
    assert!(gives > 0.25, "sank only {gives} m above its limit");
}

/// How far the middle of the strip sinks at this share of Prandtl's pressure.
fn strip_sinks_at(share: f64) -> f64 {
    let (half, depth, size) = (1.0, 2.5, 0.25);
    let expected = (2.0 + std::f64::consts::PI) * STRENGTH;
    let mut motion = clay(4.0, depth, size, true);
    motion.rest(&weight(motion.model(), WEIGHT)).unwrap();
    let across = (depth / size) as usize;
    sinks(&mut motion, [0.0, 0.0], |model, part| {
        let mut loads = weight(model, WEIGHT);
        for column in 0..(half / size) as usize {
            let push = [0.0, -part * share * expected];
            (loads.traction(model, column * across + across - 1, Side::Top, |_| push)).unwrap();
        }
        loads
    })
}

#[test]
fn a_footing_that_is_far_too_small_sinks_deep_and_the_test_goes_on() {
    for share in [1.4, 3.0] {
        let sunk = strip_sinks_at(share);
        assert!((0.5..1.5).contains(&sunk), "{share}: {sunk}");
    }
}

#[test]
fn an_upright_bank_stands_up_to_its_critical_height() {
    // It slides once its height times its weight is 3.78 times its strength. From Pastor, Thai and
    // Francescato, "New bounds for the height limit of a vertical slope", 2000. It
    // still stands at 95% of that and slides at 112%. Coarser elements hold a little more.
    let height = 4.0;
    let sinks_at = |share: f64| {
        let mut motion = clay(6.0, height, 0.25, false);
        let per_volume = share * 3.78 * STRENGTH / height;
        sinks(&mut motion, [6.0, 0.0], |model, part| {
            weight(model, part * per_volume)
        })
    };
    let (stands, slides) = (sinks_at(0.95), sinks_at(1.12));
    assert!(stands < 0.03, "sank {stands} m below its limit");
    assert!(slides > 0.15, "sank only {slides} m above its limit");
}

#[test]
fn ground_that_slid_stays_where_it_is_when_the_load_goes() {
    let mut motion = clay(8.0, 4.0, 1.0, false);
    let top = [8.0, 0.0];
    let slid = sinks(&mut motion, top, |model, part| {
        weight(model, (1.0 - part).max(0.2) * 1.3 * 3.78 * STRENGTH / 4.0)
    });
    assert!(slid > 0.05, "{slid}");
    let after = sinks(&mut motion, top, |model, _| weight(model, 0.0));
    assert!(after.abs() < 0.2 * slid, "{after} of {slid}");
}

#[test]
fn the_stress_at_nodes_stays_near_the_strength_in_a_slide() {
    let mut motion = clay(6.0, 4.0, 0.5, false);
    let slid = sinks(&mut motion, [6.0, 0.0], |model, part| {
        weight(model, part * 1.12 * 3.78 * STRENGTH / 4.0)
    });
    assert!(slid > 0.1, "{slid}");
    // Carried from inside the elements to their nodes, it would overshoot at the foot of the slide. Only
    // what sliding adds may be on top.
    let worst = (motion.average_stresses().iter()).fold(0.0, |a: f64, s| a.max(s.most_shear()));
    assert!(
        (1.0..1.1).contains(&(worst / STRENGTH)),
        "{}",
        worst / STRENGTH
    );
}

#[test]
fn unusable_shearing_is_refused() {
    let mut motion = clay(2.0, 2.0, 1.0, false);
    assert_eq!(
        motion.set_shearing(1, SHEARING),
        Err(FeaError::MissingReference)
    );
    for bad in [
        Shearing {
            strength: 0.0,
            ..SHEARING
        },
        Shearing {
            hardening: 0.0,
            ..SHEARING
        },
        Shearing {
            strength: f64::NAN,
            ..SHEARING
        },
    ] {
        assert_eq!(motion.set_shearing(0, bad), Err(FeaError::InvalidNumber));
    }
}
