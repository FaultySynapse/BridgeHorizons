//! Breaking, against where and when beam theory says a beam fails.

mod support;

use bh_fea::{Axis, FeaError, Loads, Mesh, Model, Motion, Strength};
use support::*;

const DENSITY: f64 = 7850.0;
const GRAVITY: f64 = 9.81;
const STEP: f64 = 1.0 / 120.0;

fn weight(motion: &Motion) -> Loads {
    let mut loads = Loads::new(motion.model());
    loads
        .body(motion.model(), |_| [0.0, -DENSITY * GRAVITY])
        .unwrap();
    loads
}

fn at_rest(mesh: Mesh, supports: Vec<(usize, Axis)>) -> Motion {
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
    motion.rest(&weight(&motion)).unwrap();
    motion
}

/// Runs for a while and returns how many sides broke.
fn run(motion: &mut Motion, strength: Strength, seconds: f64) -> usize {
    let mut broken = 0;
    let steps = (seconds / STEP).round() as usize;
    for _ in 0..steps {
        broken += motion.crack(&[strength]).unwrap();
        motion.step(&weight(motion), STEP).unwrap();
    }
    broken
}

fn equal(strength: f64) -> Strength {
    Strength {
        tension: strength,
        compression: strength,
    }
}

/// Elements that still share a node, directly or through others, with the first one.
fn joined_to_first(motion: &Motion) -> Vec<bool> {
    let elements = &motion.model().mesh.elements;
    let mut joined = vec![false; elements.len()];
    let mut next = vec![0];
    while let Some(i) = next.pop() {
        if std::mem::replace(&mut joined[i], true) {
            continue;
        }
        next.extend((0..elements.len()).filter(|&j| {
            !joined[j]
                && elements[i]
                    .nodes
                    .iter()
                    .any(|n| elements[j].nodes.contains(n))
        }));
    }
    joined
}

/// Held at mid-height at both ends. Peak stress in the middle is wL²/8 over d²/6.
fn span(length: f64, height: f64, along: usize) -> (Motion, f64) {
    let mesh = bar(length, height, along, 2);
    let (left, right) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, length, 0.0));
    let supports = vec![(left, Axis::X), (left, Axis::Y), (right, Axis::Y)];
    let peak = DENSITY * GRAVITY * length * length * 6.0 / (8.0 * height);
    (at_rest(mesh, supports), peak)
}

#[test]
fn a_beam_breaks_in_the_middle_once_bending_exceeds_its_strength() {
    let (mut strong, peak) = span(20.0, 1.0, 40);
    assert_eq!(run(&mut strong, equal(1.02 * peak), 0.5), 0);

    let (mut weak, _) = span(20.0, 1.0, 40);
    let nodes = weak.model().mesh.nodes.len();
    // Through the depth and no further. The first break copies two nodes and the second three.
    assert_eq!(run(&mut weak, equal(0.98 * peak), 0.3), 2);
    assert_eq!(weak.model().mesh.nodes.len(), nodes + 5);
    assert_eq!(weak.model().mesh.elements.len(), 80);
    let left = joined_to_first(&weak);
    let count = left.iter().filter(|&&l| l).count();
    assert!((38..=42).contains(&count), "{count} of 80 on the left");
}

#[test]
fn a_crack_opens_from_the_surface_and_waits_a_step_at_a_time() {
    let (mut motion, peak) = span(20.0, 1.0, 40);
    let nodes = motion.model().mesh.nodes.len();
    assert_eq!(motion.crack_unless(&[equal(0.98 * peak)], |_| true), Ok(0));
    assert_eq!(motion.crack(&[equal(0.98 * peak)]), Ok(1));
    // The surface node and the one halfway along the side come apart. The tip does not.
    assert_eq!(motion.model().mesh.nodes.len(), nodes + 2);
    assert!(joined_to_first(&motion).iter().all(|&j| j));
}

#[test]
fn pull_and_push_have_their_own_strengths() {
    for (tension, compression, breaks_below) in [(0.98, 9.0, true), (9.0, 0.98, false)] {
        let (mut motion, peak) = span(20.0, 1.0, 40);
        let nodes = motion.model().mesh.nodes.len();
        let strength = Strength {
            tension: tension * peak,
            compression: compression * peak,
        };
        assert_eq!(motion.crack(&[strength]), Ok(1));
        let copy = motion.model().mesh.nodes[nodes];
        assert_eq!(copy[1] < 0.0, breaks_below);
    }
}

#[test]
fn a_cantilever_breaks_at_its_root_and_falls_free() {
    let (length, height) = (10.0, 0.5);
    let mesh = bar(length, height, 40, 2);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let mut motion = at_rest(mesh, supports);
    let peak = DENSITY * GRAVITY * length * length * 3.0 / height;
    assert!(run(&mut motion, equal(0.8 * peak), 0.25) >= 2);
    let kept = joined_to_first(&motion).iter().filter(|&&l| l).count();
    assert!(kept <= 6, "{kept} elements left on the support");
    // The end falls at least as fast as a dropped stone would by then.
    let tip = node_at(&motion.model().mesh, length, 0.0);
    let before = motion.velocities()[tip][1];
    run(&mut motion, equal(f64::INFINITY), 0.5);
    // Turning changes the end's speed a little, so allow for it.
    let gained = motion.velocities()[tip][1] - before;
    assert!((gained / (-GRAVITY * 0.5) - 1.0).abs() < 0.1, "{gained}");
}

#[test]
fn a_crack_at_a_support_leaves_both_sides_held() {
    // Its middle is held, so it breaks there first.
    let mesh = bar(20.0, 1.0, 40, 2);
    let held = |p: &[f64; 2]| p[0] == 10.0;
    let supports: Vec<_> = (0..mesh.nodes.len())
        .filter(|&n| held(&mesh.nodes[n]))
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let mut motion = at_rest(mesh, supports);
    let peak = DENSITY * GRAVITY * 10.0 * 10.0 * 3.0;
    assert_eq!(motion.crack(&[equal(0.8 * peak)]), Ok(1));
    let model = motion.model();
    for (n, p) in model.mesh.nodes.iter().enumerate() {
        if held(p) {
            assert_eq!(model.supports.iter().filter(|s| s.0 == n).count(), 2);
        }
    }
}

#[test]
fn unusable_strengths_are_refused() {
    let (mut motion, _) = span(4.0, 1.0, 8);
    assert_eq!(motion.crack(&[]), Err(FeaError::MissingReference));
    for bad in [0.0, -1.0, f64::NAN] {
        assert_eq!(motion.crack(&[equal(bad)]), Err(FeaError::InvalidNumber));
    }
    // Loads made before a break do not fit after it.
    let loads = weight(&motion);
    assert_eq!(motion.crack(&[equal(1.0)]), Ok(1));
    assert!(motion.step(&loads, STEP).is_err());
}

#[test]
fn a_hanging_bar_breaks_across_the_pull() {
    // Held all across its top, where the seams run along the pull.
    let mesh = Mesh::mapped(40, 4, 0, |s, t| [0.5 * t, -10.0 * s]);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][1] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let mut motion = at_rest(mesh, supports);
    let peak = DENSITY * GRAVITY * 10.0;
    assert_eq!(run(&mut motion, equal(0.8 * peak), 0.25), 4);
    // All four sides are in one row, so the copies are all at one height.
    let nodes = &motion.model().mesh.nodes;
    let height = nodes[nodes.len() - 1][1];
    let original = 40 * (3 * 4 + 2) + 2 * 4 + 1;
    assert!(nodes[original..].iter().all(|p| p[1] == height));
}

#[test]
fn separate_pieces_break_at_the_same_time() {
    let mut mesh = bar(20.0, 1.0, 40, 2);
    mesh.append(&Mesh::mapped(40, 2, 0, |s, t| [20.0 * s, t + 9.5]));
    let supports = [(0.0, 0.0), (20.0, 0.0), (0.0, 10.0), (20.0, 10.0)]
        .iter()
        .flat_map(|&(x, y)| {
            let n = node_at(&mesh, x, y);
            [(n, Axis::X), (n, Axis::Y)]
        })
        .collect();
    let mut motion = at_rest(mesh, supports);
    let peak = DENSITY * GRAVITY * 20.0 * 20.0 * 6.0 / 8.0;
    assert_eq!(motion.crack(&[equal(0.9 * peak)]), Ok(2));
}

#[test]
fn both_sides_of_a_break_keep_moving_as_they_were() {
    let (mut motion, peak) = span(20.0, 1.0, 40);
    let nodes = motion.model().mesh.nodes.len();
    let mut loads = weight(&motion);
    loads.add(&weight(&motion), 1.0).unwrap();
    for _ in 0..4 {
        motion.step(&loads, STEP).unwrap();
    }
    assert_eq!(motion.crack(&[equal(0.9 * peak)]), Ok(1));
    let mesh = &motion.model().mesh;
    for copy in nodes..mesh.nodes.len() {
        let original = (0..nodes)
            .find(|&n| mesh.nodes[n] == mesh.nodes[copy])
            .unwrap();
        assert!(motion.velocities()[copy][1] < -0.01);
        assert_eq!(motion.velocities()[copy], motion.velocities()[original]);
        assert_eq!(
            motion.displacements()[copy],
            motion.displacements()[original]
        );
    }
}
