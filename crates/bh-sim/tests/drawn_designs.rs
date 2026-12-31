//! Designs as a player would draw them, against results known from theory.

use bh_model::{
    Anchor, CurveType, JointSetting, JointType, MaterialId, Member, ModelError, PartId, Placement,
    Point, ROAD_MASS, Site, Station, Structure, TestLoad,
};
use bh_sim::{Analysis, AnalysisMesh, AnalysisResult, OutsideForce, SimError, TestRun};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;

fn member(material: MaterialId, curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
    Member {
        road: false,
        placement: Placement::default(),
        material,
        curve,
        stations: points
            .iter()
            .map(|&(x, y, height)| Station {
                position: Point { x, y },
                height,
            })
            .collect(),
    }
}

fn straight(material: MaterialId, points: &[(f64, f64, f64)]) -> Member {
    member(material, CurveType::Straight, points)
}

/// Steel, so that it hardly gives under the materials tested on it.
fn block(from: f64, to: f64, y: f64, height: f64) -> Anchor {
    Anchor {
        body: straight(MaterialId::Steel, &[(from, y, height), (to, y, height)]),
        goes_on: None,
    }
}

fn analyse(members: Vec<Member>, anchors: Vec<Anchor>) -> Result<Analysis, SimError> {
    Analysis::new(
        &Structure::from(members),
        &Site {
            anchors,
            ..Site::default()
        },
        WIDTH,
    )
}

fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = (actual / expected - 1.0).abs();
    assert!(error < tolerance, "{actual} != {expected}, off by {error}");
}

fn node_at(mesh: &AnalysisMesh, member: usize, x: f64, y: f64) -> usize {
    let distance = |n: &usize| (mesh.nodes[*n][0] - x).hypot(mesh.nodes[*n][1] - y);
    let nearest = mesh.members[member]
        .clone()
        .min_by(|a, b| distance(a).total_cmp(&distance(b)))
        .unwrap();
    assert!(distance(&nearest) < 1e-6, "no node at {x}, {y}");
    nearest
}

fn own_weight(members: Vec<Member>, anchors: Vec<Anchor>) -> (AnalysisMesh, AnalysisResult) {
    let analysis = analyse(members, anchors).unwrap();
    (analysis.mesh(), analysis.under_own_weight())
}

#[test]
fn beam_between_two_blocks_matches_beam_theory() {
    let (gap, height) = (20.0, 1.0);
    let beam = straight(
        MaterialId::Steel,
        &[(-13.0, 0.0, height), (13.0, 0.0, height)],
    );
    let blocks = vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let (mesh, result) = own_weight(vec![beam], blocks);

    let steel = MaterialId::Steel.properties();
    let weight = steel.density * GRAVITY; // per volume
    let (e, inertia) = (steel.youngs_modulus, height.powi(3) / 12.0);
    let shear_modulus = e / (2.0 * (1.0 + steel.poisson_ratio));
    let stress = |moment: f64| moment * (height / 2.0) / inertia / steel.tensile_strength;

    let bottom = result.stress[node_at(&mesh, 0, 0.0, -0.5)].signed();
    let top = result.stress[node_at(&mesh, 0, 0.0, 0.5)].signed();
    let middle = -result.displacements[node_at(&mesh, 0, 0.0, 0.0)][1];
    // Built in at both ends: wL²/24 at midspan, and wL⁴/384EI plus shear.
    let moment = weight * height * gap * gap / 24.0;
    let drop = weight * height * gap.powi(4) / (384.0 * e * inertia)
        + weight * gap * gap / (8.0 * 5.0 / 6.0 * shear_modulus);
    // The blocks and joints give a little, as if the gap were wider.
    assert_within(bottom, stress(moment), 0.05);
    assert_within(-top, stress(moment), 0.06);
    assert_within(middle, drop, 0.08);
}

#[test]
fn cantilever_from_a_block_matches_beam_theory() {
    // 20 m clear of the block, drawn towards it and away from it.
    for ends in [(-26.0, 0.0), (0.0, -26.0)] {
        let beam = straight(MaterialId::Steel, &[(ends.0, 0.0, 1.0), (ends.1, 0.0, 1.0)]);
        let (mesh, result) = own_weight(vec![beam], vec![block(-30.0, -20.0, 0.0, 3.0)]);
        let steel = MaterialId::Steel.properties();
        let weight = steel.density * GRAVITY;
        let tip = -result.displacements[node_at(&mesh, 0, 0.0, 0.0)][1];
        let drop = weight * 20f64.powi(4) / (8.0 * steel.youngs_modulus / 12.0);
        assert_within(tip, drop, 0.05);
        // Halfway out the moment is wL²/8, whatever the block does.
        let stress = weight * 20f64.powi(2) / 8.0 * 6.0 / steel.tensile_strength;
        assert_within(
            result.stress[node_at(&mesh, 0, -10.0, 0.5)].signed(),
            stress,
            0.03,
        );
    }
}

#[test]
fn placement_only_moves_a_straight_beam() {
    // Drawn along its top or bottom edge, a beam is the one drawn along its middle.
    let beam = |y: f64, placement| Member {
        placement,
        ..straight(MaterialId::Steel, &[(-13.0, y, 1.0), (13.0, y, 1.0)])
    };
    let answer = |member| {
        let blocks = vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
        let (mesh, result) = own_weight(vec![member], blocks);
        [-0.5, 0.0, 0.5].map(|y| {
            let node = node_at(&mesh, 0, 0.0, y);
            (result.displacements[node][1], result.stress[node].signed())
        })
    };
    let centred = answer(beam(0.0, Placement::Centred));
    for (y, placement) in [(-0.5, Placement::Left), (0.5, Placement::Right)] {
        let placed = answer(beam(y, placement));
        for (placed, centred) in placed.iter().zip(&centred) {
            assert_within(placed.0, centred.0, 1e-6);
            assert!((placed.1 - centred.1).abs() < 1e-6);
        }
    }
}

#[test]
fn posts_carry_the_whole_beam_through_their_joints() {
    // Tops of the posts reach the middle of the beam, as they would on a grid.
    let beam = straight(MaterialId::Concrete, &[(-10.0, 0.0, 1.0), (10.0, 0.0, 1.0)]);
    let post = |x: f64| straight(MaterialId::Concrete, &[(x, -8.0, 1.0), (x, 0.0, 1.0)]);
    let feet = vec![block(-8.0, -4.0, -9.0, 3.0), block(4.0, 8.0, -9.0, 3.0)];
    let (mesh, result) = own_weight(vec![beam, post(-6.0), post(6.0)], feet);
    let concrete = MaterialId::Concrete.properties();
    // Half the beam and the 3.5 m of post below it. Bending cancels in the middle of the post's
    // depth.
    let push = concrete.density * GRAVITY * (10.0 + 3.5);
    for (member, x) in [(1, -6.0), (2, 6.0)] {
        let share = result.stress[node_at(&mesh, member, x, -4.0)].signed();
        assert_within(-share, push / concrete.compressive_strength, 0.02);
    }
}

#[test]
fn slender_arch_carries_its_weight_in_compression() {
    // Circular through these points, 40 m wide and 5 m high.
    let arch = member(
        MaterialId::Concrete,
        CurveType::Smooth,
        &[(-20.0, 0.0, 0.3), (0.0, 5.0, 0.3), (20.0, 0.0, 0.3)],
    );
    let ends = vec![block(-21.0, -19.5, -0.5, 2.0), block(19.5, 21.0, -0.5, 2.0)];
    let (mesh, result) = own_weight(vec![arch], ends);
    let concrete = MaterialId::Concrete.properties();
    let crown = result.stress[node_at(&mesh, 0, 0.0, 5.0)].signed() * concrete.compressive_strength;
    // A parabola with an even load has thrust wL²/8f.
    let push = concrete.density * GRAVITY * 40f64.powi(2) / (8.0 * 5.0);
    assert_within(-crown, push, 0.06);
}

#[test]
fn answer_does_not_depend_on_drawing_order_or_side() {
    let beam = straight(MaterialId::Steel, &[(-12.0, 0.0, 0.8), (12.0, 0.0, 0.8)]);
    let brace = straight(MaterialId::Timber, &[(-10.0, -5.0, 0.6), (-3.0, 0.0, 0.6)]);
    let mirrored = |m: &Member| {
        let mut m = m.clone();
        for s in &mut m.stations {
            s.position.x = -s.position.x;
        }
        m
    };
    let anchors = || {
        vec![
            block(-15.0, -9.0, 0.0, 2.0),
            block(9.0, 15.0, 0.0, 2.0),
            block(-12.0, -9.0, -5.0, 2.0),
            block(9.0, 12.0, -5.0, 2.0),
        ]
    };
    let drop = |members: Vec<Member>, beam: usize| {
        let (mesh, result) = own_weight(members, anchors());
        result.displacements[node_at(&mesh, beam, 0.0, 0.0)][1]
    };
    let reference = drop(vec![beam.clone(), brace.clone()], 0);
    assert_within(drop(vec![brace.clone(), beam.clone()], 1), reference, 1e-6);
    assert_within(
        drop(vec![beam.clone(), mirrored(&brace)], 0),
        reference,
        1e-3,
    );
    // The brace helps, so its joints do something.
    assert!(drop(vec![beam], 0) < 1.2 * reference);
}

#[test]
fn results_are_laid_out_for_drawing() {
    let beam = straight(MaterialId::Steel, &[(-4.0, 0.0, 1.0), (4.0, 0.0, 1.0)]);
    let post = straight(MaterialId::Steel, &[(0.0, 0.0, 1.0), (0.0, 4.0, 1.0)]);
    let (mesh, result) = own_weight(vec![beam, post], vec![block(-6.0, -2.0, 0.0, 3.0)]);
    assert_eq!(mesh.members[0].start, 0);
    assert_eq!(mesh.members[0].end, mesh.members[1].start);
    // Nothing of the anchor is left in.
    assert_eq!(mesh.members[1].end, mesh.nodes.len());
    let [first, second] = &mesh.member_triangles[..] else {
        panic!("two members");
    };
    assert_eq!(
        (first.start, second.end),
        (0, mesh.triangles.len()),
        "all of them"
    );
    for (nodes, own) in mesh.members.iter().zip([first, second]) {
        let mut corners = mesh.triangles[own.clone()].as_flattened().iter();
        assert!(!own.is_empty() && corners.all(|node| nodes.contains(node)));
    }
    assert_eq!(result.stress.len(), mesh.nodes.len());
    assert_eq!(result.displacements.len(), mesh.nodes.len());
    let area: f64 = (mesh.triangles.iter())
        .map(|t| {
            let [a, b, c] = t.map(|n| mesh.nodes[n]);
            let twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            assert!(twice > 0.0, "clockwise triangle");
            twice / 2.0
        })
        .sum();
    assert_within(area, 8.0 + 4.0, 1e-9);
}

#[test]
fn says_which_member_is_the_problem() {
    let ground = || vec![block(-6.0, -2.0, 0.0, 3.0)];
    let from = |x: f64, y: f64| straight(MaterialId::Steel, &[(x, y, 1.0), (x + 8.0, y, 1.0)]);
    let beam = |y| from(-4.0, y);
    let error = |members| analyse(members, ground()).err();
    assert_eq!(error(vec![beam(0.0)]), None);
    // Clear of everything, and touching without overlapping.
    for loose in [beam(5.0), from(4.0, 0.0)] {
        let expected = Some(SimError::NotHeld { member: 1 });
        assert_eq!(error(vec![beam(0.0), loose]), expected);
    }
    assert_eq!(
        error(vec![
            beam(0.0),
            straight(MaterialId::Steel, &[(0.0, 0.0, 1.0)])
        ]),
        Some(SimError::Shape {
            member: 1,
            reason: ModelError::TooFewStations
        })
    );
    let wire = straight(MaterialId::Steel, &[(-4.0, 0.0, 0.01), (500.0, 0.0, 0.01)]);
    assert_eq!(
        error(vec![beam(0.0), wire]),
        Some(SimError::TooSlender { member: 1 })
    );
    let no_anchor = analyse(vec![beam(0.0)], vec![]).err();
    assert_eq!(no_anchor, Some(SimError::NotHeld { member: 0 }));
    let bad_anchor = analyse(vec![beam(0.0)], vec![block(1.0, 1.0, 0.0, 3.0)]).err();
    assert_eq!(bad_anchor, Some(SimError::Anchor { anchor: 0 }));
    let crossing = [(-4.0, 0.0), (4.0, 0.0), (4.0, 3.0), (2.0, 3.0), (2.0, -3.0)];
    let body = straight(MaterialId::Steel, &crossing.map(|(x, y)| (x, y, 0.5)));
    let bad_anchor = analyse(
        vec![beam(0.0)],
        vec![Anchor {
            body,
            goes_on: None,
        }],
    )
    .err();
    assert_eq!(bad_anchor, Some(SimError::Anchor { anchor: 0 }));
    let structure = Structure::default();
    for width in [0.0, f64::NAN] {
        let error = Analysis::new(&structure, &Site::default(), width).err();
        assert_eq!(error, Some(SimError::InvalidWidth));
    }
}

#[test]
fn nothing_built_gives_an_empty_answer() {
    for anchors in [vec![], vec![block(0.0, 2.0, 0.0, 1.0)]] {
        let (mesh, result) = own_weight(vec![], anchors);
        assert!(mesh.nodes.is_empty() && mesh.triangles.is_empty());
        assert!(result.stress.is_empty());
    }
}

#[test]
fn anchor_is_held_underneath_only() {
    // A soft, tall block squashes under its own weight. In the middle of a wide one the sides
    // cannot spread, so the top sinks by wh²/2E, times (1 - ν²).
    let height = 4.0;
    let anchor = Anchor {
        body: straight(
            MaterialId::Timber,
            &[(-20.0, 0.0, height), (20.0, 0.0, height)],
        ),
        goes_on: None,
    };
    // A thin plate that rides on top without adding much.
    let plate = straight(MaterialId::Timber, &[(-1.0, 1.95, 0.1), (1.0, 1.95, 0.1)]);
    let (mesh, result) = own_weight(vec![plate], vec![anchor]);
    let sunk = -result.displacements[node_at(&mesh, 0, 0.0, 1.95)][1];
    let timber = MaterialId::Timber.properties();
    let free = timber.density * GRAVITY * height * height / (2.0 * timber.youngs_modulus);
    let expected = free * (1.0 - timber.poisson_ratio.powi(2));
    assert_within(sunk, expected, 0.08);
}

#[test]
fn width_does_not_change_the_answer_under_own_weight() {
    let results = [1.0, 20.0].map(|width| {
        let members = vec![
            straight(MaterialId::Timber, &[(-9.0, 0.0, 1.0), (9.0, 0.0, 1.0)]),
            straight(MaterialId::Steel, &[(0.0, 0.0, 0.5), (0.0, 3.0, 0.5)]),
        ];
        let site = Site {
            anchors: vec![block(-12.0, -6.0, 0.0, 3.0), block(6.0, 12.0, 0.0, 3.0)],
            ..Site::default()
        };
        let analysis = Analysis::new(&Structure::from(members), &site, width).unwrap();
        let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());
        result.displacements[node_at(&mesh, 1, 0.0, 3.0)][1]
    });
    assert_within(results[1], results[0], 1e-6);
}

#[test]
fn stress_does_not_depend_on_which_way_a_member_points() {
    // At 45° half of the bending stress shows up as shear.
    let beam = straight(MaterialId::Timber, &[(0.0, 0.0, 1.0), (20.0, 20.0, 1.0)]);
    let (mesh, result) = own_weight(vec![beam], vec![block(-3.0, 3.0, 0.0, 6.0)]);
    let timber = MaterialId::Timber.properties();
    let weight = timber.density * GRAVITY;
    // 10√2 m of the member hangs beyond the middle, with its weight centred 5 m out.
    let beyond = 10.0 * 2f64.sqrt();
    let bending = weight * beyond * 5.0 * 6.0;
    let push = weight * beyond / 2f64.sqrt();
    let half = 0.5 / 2f64.sqrt();
    let top = result.stress[node_at(&mesh, 0, 10.0 - half, 10.0 + half)].signed();
    assert_within(top, (bending - push) / timber.tensile_strength, 0.02);
}

#[test]
fn stacked_members_are_refused_before_memory_runs_out() {
    let stack = |count| {
        let beam = straight(MaterialId::Steel, &[(-5.0, 0.0, 0.2), (35.0, 0.0, 0.2)]);
        analyse(vec![beam; count], vec![block(-6.0, 0.0, 0.0, 3.0)]).err()
    };
    assert_eq!(stack(2), None);
    assert_eq!(stack(30), Some(SimError::TooMuchOverlap));
}

/// How far the end of a timber member sinks when it sticks out 20 m from a block at its left.
fn sink(points: &[(f64, f64, f64)], tip: (f64, f64)) -> f64 {
    let beam = straight(MaterialId::Timber, points);
    let (mesh, result) = own_weight(vec![beam], vec![block(-10.0, 0.0, 0.0, 4.0)]);
    -result.displacements[node_at(&mesh, 0, tip.0, tip.1)][1]
}

#[test]
fn legs_that_overlap_along_their_length_bend_as_one_deep_beam() {
    // A narrow U on its side. The legs are 1 m deep and half a metre apart.
    let u = sink(
        &[
            (-6.0, -0.25, 1.0),
            (19.5, -0.25, 1.0),
            (19.5, 0.25, 1.0),
            (-6.0, 0.25, 1.0),
        ],
        (20.0, -0.75),
    );
    let deep = sink(&[(-6.0, 0.0, 1.5), (20.0, 0.0, 1.5)], (20.0, -0.75));
    assert_within(u, deep, 0.03);
}

#[test]
fn members_that_lie_over_themselves_can_be_analysed() {
    let loops = [
        // Crosses itself.
        straight(
            MaterialId::Timber,
            &[(-4.0, 0.0), (6.0, 0.0), (6.0, 6.0), (2.0, 6.0), (2.0, -4.0)]
                .map(|(x, y)| (x, y, 1.0)),
        ),
        // Closes into a ring.
        member(
            MaterialId::Timber,
            CurveType::Smooth,
            &[(0.0, 0.0), (5.0, 5.0), (0.0, 10.0), (-5.0, 5.0), (0.0, 0.0)]
                .map(|(x, y)| (x, y, 1.0)),
        ),
        // No room inside its bends.
        straight(
            MaterialId::Timber,
            &[(0.0, 0.0), (9.0, 0.0), (10.0, 1.0), (10.0, 10.0)].map(|(x, y)| (x, y, 4.0)),
        ),
        // Curves that tighten and open quickly, to less than half the depth.
        member(
            MaterialId::Timber,
            CurveType::Smooth,
            &[(-6.0, 0.0), (0.7, 7.1), (2.9, 7.7), (2.7, 9.9), (3.6, 7.1)]
                .map(|(x, y)| (x, y, 1.75)),
        ),
        member(
            MaterialId::Timber,
            CurveType::Smooth,
            &[
                (-6.0, 0.0),
                (8.73593, 5.21108),
                (3.07159, 3.07387),
                (7.87568, 7.66),
            ]
            .map(|(x, y)| (x, y, 0.8974)),
        ),
    ];
    for shape in loops {
        let analysis = analyse(vec![shape], vec![block(-6.0, 0.5, -2.0, 4.0)]);
        assert!(analysis.is_ok(), "{:?}", analysis.err());
    }
}

#[test]
fn full_circle_is_joined_where_its_ends_meet() {
    // Standing on a block at the bottom, it is as stiff with its ends at the side as at the top.
    let points = [(0.0, 5.0), (5.0, 0.0), (0.0, -5.0), (-5.0, 0.0)];
    let drops = [0, 1].map(|first| {
        let stations: Vec<_> = (0..5)
            .map(|i| points[(first + i) % 4])
            .map(|(x, y)| (x, y, 0.5))
            .collect();
        let ring = member(MaterialId::Timber, CurveType::Smooth, &stations);
        let (mesh, result) = own_weight(vec![ring], vec![block(-1.0, 1.0, -6.0, 2.0)]);
        -result.displacements[node_at(&mesh, 0, 0.0, 5.0)][1]
    });
    assert_within(drops[0], drops[1], 0.01);
}

#[test]
fn ring_is_joined_when_its_ends_do_not_quite_match() {
    // Held at its right, with its ends at the top.
    let sag = |(placement, line): (Placement, f64), last_height: f64, side: f64| {
        let points = [
            (0.0, line, 1.0),
            (line, 0.0, 1.0),
            (0.0, -line, 1.0),
            (-side * line / 5.0, 0.0, 1.0),
            (0.0, line, last_height),
        ];
        let mut ring = member(MaterialId::Timber, CurveType::Smooth, &points);
        ring.placement = placement;
        // A short stub comes first, so that the ring is not the first in the mesh.
        let stub = straight(MaterialId::Steel, &[(5.8, 0.0, 0.5), (7.0, 0.0, 0.5)]);
        let (_, result) = own_weight(vec![stub, ring], vec![block(4.0, 6.0, 0.0, 2.0)]);
        let moved = result.displacements.iter().map(|d| d[0].hypot(d[1]));
        moved.fold(0.0, f64::max)
    };
    // Drawn clockwise along its middle, its inside or its outside, it is the same ring.
    let centred = sag((Placement::Centred, 5.0), 1.0, 5.0);
    for drawn in [
        (Placement::Centred, 5.0),
        (Placement::Left, 4.5),
        (Placement::Right, 5.5),
    ] {
        let circle = sag(drawn, 1.0, 5.0);
        assert_within(circle, centred, 0.01);
        assert_within(sag(drawn, 1.0001, 5.0), circle, 0.01);
        assert_within(sag(drawn, 1.0, 5.01), circle, 0.02);
        // Only slightly thicker, over its last quarter.
        assert_within(sag(drawn, 1.2, 5.0), circle, 0.05);
    }
}

fn load(x: f64, y: f64, mass: f64) -> TestLoad {
    TestLoad {
        position: Point { x, y },
        mass,
    }
}

#[test]
fn test_load_at_midspan_matches_beam_theory() {
    let (gap, height, mass) = (20.0, 1.0, 40_000.0);
    let beam = straight(
        MaterialId::Steel,
        &[(-13.0, 0.0, height), (13.0, 0.0, height)],
    );
    let blocks = vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let analysis = analyse(vec![beam], blocks).unwrap();
    let mesh = analysis.mesh();
    let alone = analysis.under_own_weight();
    let loaded = analysis.under(&[load(0.0, 2.0, mass)]).unwrap();

    let steel = MaterialId::Steel.properties();
    let force = mass * GRAVITY / WIDTH; // per metre of width
    let (e, inertia) = (steel.youngs_modulus, height.powi(3) / 12.0);
    let shear_modulus = e / (2.0 * (1.0 + steel.poisson_ratio));
    // Built in at both ends: PL/8 at midspan, less the metre it is spread over, and PL³/192EI
    // plus shear.
    let moment = force * (gap - 1.0) / 8.0;
    let stress = moment * (height / 2.0) / inertia / steel.tensile_strength;
    let drop = force * gap.powi(3) / (192.0 * e * inertia)
        + force * gap / (4.0 * 5.0 / 6.0 * shear_modulus);
    let bottom = node_at(&mesh, 0, 0.0, -0.5);
    assert_within(
        loaded.result.stress[bottom].signed() - alone.stress[bottom].signed(),
        stress,
        0.02,
    );
    let middle = node_at(&mesh, 0, 0.0, 0.0);
    let moved = alone.displacements[middle][1] - loaded.result.displacements[middle][1];
    // The blocks give a little too.
    assert_within(moved, drop, 0.05);

    let standing = loaded.standing[0].unwrap();
    assert_eq!(standing.position, [0.0, 0.5]);
    assert_eq!(
        standing.displacement,
        loaded.result.displacements[node_at(&mesh, 0, 0.0, 0.5)]
    );
}

#[test]
fn test_loads_on_a_cantilever_add_up_by_their_distance() {
    let beam = straight(MaterialId::Timber, &[(-26.0, 0.0, 1.0), (0.0, 0.0, 1.0)]);
    let analysis = analyse(vec![beam], vec![block(-30.0, -20.0, 0.0, 3.0)]).unwrap();
    let mesh = analysis.mesh();
    let top = node_at(&mesh, 0, -10.0, 0.5);
    let alone = analysis.under_own_weight().stress[top].signed();
    let timber = MaterialId::Timber.properties();
    // What each adds 10 m from the end is its weight times how much further out it stands.
    let loads = [load(-2.0, 0.5, 3_000.0), load(-6.0, 0.5, 5_000.0)];
    let moment = (3_000.0 * 8.0 + 5_000.0 * 4.0) * GRAVITY / WIDTH;
    let added = analysis.under(&loads).unwrap().result.stress[top].signed() - alone;
    assert_within(added, moment * 6.0 / timber.tensile_strength, 0.01);
    // Half over the edge, all of it still counts, on the half metre that is there.
    let tip = analysis.under(&[load(-0.001, 0.5, 5_000.0)]).unwrap();
    let moment = 5_000.0 * 9.75 * GRAVITY / WIDTH;
    assert_within(
        tip.result.stress[top].signed() - alone,
        moment * 6.0 / timber.tensile_strength,
        0.01,
    );
    // Closer to the block than that, it adds nothing there.
    let near = analysis.under(&[load(-14.0, 0.5, 5_000.0)]).unwrap();
    assert!((near.result.stress[top].signed() - alone).abs() < 0.01 * added);
}

#[test]
fn test_loads_that_no_member_carries_change_nothing() {
    let beam = straight(MaterialId::Timber, &[(-26.0, 0.0, 1.0), (0.0, 0.0, 1.0)]);
    let analysis = analyse(vec![beam], vec![block(-30.0, -20.0, 0.0, 3.0)]).unwrap();
    let alone = analysis.under_own_weight();
    assert_eq!(analysis.under(&[]).unwrap().result, alone);
    // One over nothing, and one on the ground, where the block's lower edge is held.
    let loaded = (analysis.under(&[load(3.0, 0.0, 9_000.0), load(-29.0, 0.0, 9_000.0)])).unwrap();
    assert_eq!(loaded.standing[0], None);
    let [x, y] = loaded.standing[1].unwrap().position;
    assert!((x + 29.0).abs() < 1e-9 && (y - 1.5).abs() < 1e-9);
    for (with, without) in loaded.result.stress.iter().zip(&alone.stress) {
        assert!((with.tension - without.tension).abs() < 1e-3);
        assert!((with.compression - without.compression).abs() < 1e-3);
    }
}

#[test]
fn test_loads_beyond_calculation_are_refused() {
    let beam = straight(MaterialId::Timber, &[(-26.0, 0.0, 1.0), (0.0, 0.0, 1.0)]);
    let analysis = analyse(vec![beam], vec![block(-30.0, -20.0, 0.0, 3.0)]).unwrap();
    let refused = analysis.under(&[load(-5.0, 0.0, f64::INFINITY)]);
    assert_eq!(refused, Err(SimError::OutOfRange));
}

#[test]
fn test_loads_stand_on_the_outside_of_a_member_that_crosses_itself() {
    // Along the ground, up, back, and down through itself.
    let points = [(-4.0, 0.0), (6.0, 0.0), (6.0, 6.0), (2.0, 6.0), (2.0, -4.0)];
    let shape = straight(MaterialId::Timber, &points.map(|(x, y)| (x, y, 1.0)));
    let analysis = analyse(vec![shape], vec![block(-6.0, 0.5, -2.0, 4.0)]).unwrap();
    // In the loop, on top of it, and at the crossing, where only the top is outside.
    let loads = [(4.0, 0.2), (4.0, 9.0), (2.2, 0.2)].map(|(x, y)| load(x, y, 1_000.0));
    let standing = analysis.under(&loads).unwrap().standing;
    for (standing, height) in standing.iter().zip([0.5, 6.5, 6.5]) {
        assert!((standing.unwrap().position[1] - height).abs() < 1e-6);
    }
}

#[test]
fn sag_is_how_far_the_tip_of_a_leaning_beam_moves() {
    let beam = straight(
        MaterialId::Timber,
        &[(0.0, 10.0, 0.5), (10.0, 0.25, 0.5), (12.0, 0.25, 0.5)],
    );
    let analysis = analyse(vec![beam], vec![block(10.0, 12.0, 0.0, 1.0)]).unwrap();
    let mesh = analysis.mesh();
    let result = analysis.under_own_weight();
    let [x, y] = result.displacements[node_at(&mesh, 0, 0.0, 10.0)];
    assert!(x.abs() > 0.5 * y.abs());
    assert_within(analysis.sag(), x.hypot(y), 0.01);
}

/// The type of the only joint of two parts.
fn join(a: PartId, b: PartId, joint: JointType) -> JointSetting {
    JointSetting {
        between: [a, b],
        near: Point { x: 0.0, y: 0.0 },
        joint,
    }
}

fn analyse_joined(
    members: Vec<Member>,
    joints: Vec<JointSetting>,
    anchors: Vec<Anchor>,
) -> Result<Analysis, SimError> {
    Analysis::new(
        &Structure {
            members,
            joints,
            ..Structure::default()
        },
        &Site {
            anchors,
            ..Site::default()
        },
        WIDTH,
    )
}

#[test]
fn beam_on_two_circles_bends_as_theory_says() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    // A circle in the middle of each block, with 1 m of the beam beyond each.
    let blocks = vec![block(-13.0, -11.0, 0.0, 3.0), block(11.0, 13.0, 0.0, 3.0)];
    let members = vec![beam, circle(-12.0, 0.0, 0.1), circle(12.0, 0.0, 0.1)];
    let analysis = analyse(members, blocks).unwrap();
    let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());

    let timber = MaterialId::Timber.properties();
    let weight = timber.density * GRAVITY;
    let (gap, beyond) = (24.0f64, 1.0f64);
    let shear_modulus = timber.youngs_modulus / (2.0 * (1.0 + timber.poisson_ratio));
    let bending = timber.youngs_modulus / 12.0;
    // Free to turn: wL²/8 at midspan, and 5wL⁴/384EI plus shear. The ends hold it up a little.
    let end_moment = weight * beyond * beyond / 2.0;
    let moment = weight * gap * gap / 8.0 - end_moment;
    let drop = 5.0 * weight * gap.powi(4) / (384.0 * bending)
        - end_moment * gap * gap / (8.0 * bending)
        + weight * gap * gap / (8.0 * 5.0 / 6.0 * shear_modulus);
    let stress =
        |x: f64, y: f64| result.stress[node_at(&mesh, 0, x, y)].signed() * timber.tensile_strength;
    assert_within(stress(0.0, -0.5), moment * 6.0, 0.01);
    let sunk = -result.displacements[node_at(&mesh, 0, 0.0, 0.0)][1];
    assert_within(sunk, drop, 0.01);
    // Along the edge it is only pulled, so it stretches by stress over stiffness, and gets thinner
    // across by Poisson's ratio.
    let edge = result.strain[node_at(&mesh, 0, 0.0, -0.5)];
    assert_within(edge.longer, moment * 6.0 / timber.youngs_modulus, 0.01);
    assert_within(edge.shorter, timber.poisson_ratio * edge.longer, 0.02);
}

#[test]
fn merged_members_are_as_heavy_and_as_stiff_as_one_solid() {
    // Two beams, one half a metre higher, against one with the depth of both.
    let beam =
        |y: f64, height: f64| straight(MaterialId::Steel, &[(-27.0, y, height), (0.0, y, height)]);
    let ground = || vec![block(-30.0, -20.0, 0.0, 6.0)];
    let measure = |members: Vec<Member>, joints: Vec<JointSetting>| {
        let analysis = analyse_joined(members, joints, ground()).unwrap();
        let result = analysis.under_own_weight();
        let mesh = analysis.mesh();
        let bottom = result.stress[node_at(&mesh, 0, -9.0, -0.75)].signed();
        (total(&result.weights)[1], analysis.sag(), bottom)
    };
    let solid = measure(vec![beam(0.0, 1.5)], vec![]);
    let pair = || vec![beam(-0.25, 1.0), beam(0.25, 1.0)];
    let merged = measure(pair(), vec![]);
    assert_within(merged.0, solid.0, 0.001);
    assert_within(merged.1, solid.1, 0.02);
    assert_within(merged.2, solid.2, 0.02);

    // Bolted, both keep the half metre they share.
    let bolts = join(PartId::Member(0), PartId::Member(1), JointType::Bolted);
    let bolted = measure(pair(), vec![bolts]);
    assert_within(bolted.0, solid.0 * 2.0 / 1.5, 1e-6);
    // The middle adds little stiffness, but much weight.
    assert!(bolted.1 > 1.2 * solid.1, "{} and {}", bolted.1, solid.1);
}

#[test]
fn three_merged_members_are_one_solid_in_any_order() {
    // Two long beams that are bolted to each other, and a short one that both merge with.
    let beam =
        |from: f64, to: f64| straight(MaterialId::Steel, &[(from, 0.0, 1.0), (to, 0.0, 1.0)]);
    let members = [beam(-14.0, 6.0), beam(-14.0, 6.0), beam(-4.0, 0.0)];
    for order in [[0, 1, 2], [0, 2, 1], [2, 0, 1]] {
        let place =
            |member: usize| PartId::Member(order.iter().position(|&i| i == member).unwrap());
        let bolts = join(place(0), place(1), JointType::Bolted);
        let analysis = analyse_joined(
            order.map(|i: usize| members[i].clone()).to_vec(),
            vec![bolts],
            vec![block(-16.0, -10.0, 0.0, 3.0)],
        )
        .unwrap();
        let weight = -total(&analysis.under_own_weight().weights)[1];
        let volume = weight / (MaterialId::Steel.properties().density * GRAVITY * WIDTH);
        // Both long ones, less one layer along the short one.
        assert_within(volume, 40.0 - 4.0, 0.005);
    }
}

#[test]
fn members_that_ignore_each_other_do_not_hold_each_other() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let post = straight(MaterialId::Timber, &[(0.0, -5.0, 1.0), (0.0, 5.0, 1.0)]);
    let blocks = || vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let apart = join(PartId::Member(0), PartId::Member(1), JointType::Separate);
    let pair = vec![beam, post];
    assert!(analyse_joined(pair.clone(), vec![], blocks()).is_ok());
    let error = analyse_joined(pair, vec![apart], blocks()).err();
    assert_eq!(error, Some(SimError::NotHeld { member: 1 }));
}

#[test]
fn a_load_stands_on_a_deck_that_a_post_passes() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let post = straight(MaterialId::Timber, &[(0.0, -5.0, 1.0), (0.0, 5.0, 1.0)]);
    let blocks = || {
        vec![
            block(-16.0, -10.0, 0.0, 3.0),
            block(10.0, 16.0, 0.0, 3.0),
            block(-3.0, 3.0, -5.0, 3.0),
        ]
    };
    let mass = 10e3;
    let press = |joint, y: f64| {
        let joint = join(PartId::Member(0), PartId::Member(1), joint);
        let pair = vec![beam.clone(), post.clone()];
        let analysis = analyse_joined(pair, vec![joint], blocks()).unwrap();
        let loaded = analysis.under(&[load(0.0, y, mass)]).unwrap();
        // How much more the ground under the post holds.
        let before = analysis.under_own_weight().ground;
        let taken =
            loaded.result.ground.last().unwrap().newtons[1] - before.last().unwrap().newtons[1];
        let height = loaded.standing[0].unwrap().position[1];
        (height, taken / (mass * GRAVITY))
    };
    // The post takes nothing of what stands on the deck, and all of what stands on itself.
    for (y, height, share) in [(0.6, 0.5, 0.0), (4.0, 5.0, 1.0)] {
        let (found, taken) = press(JointType::Separate, y);
        assert_within(found, height, 1e-6);
        assert!((taken - share).abs() < 1e-6, "{taken}");
    }
    // Where they are one solid, the deck is inside the post.
    assert_within(press(JointType::Merged, 0.6).0, 5.0, 1e-6);
}

#[test]
fn a_load_stands_on_a_deck_that_the_ground_passes() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    // Low on the left, where it holds the deck, and high on the right.
    let blocks = || vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 6.0)];
    // A circle holds it there. Without a choice, the deck ignores the ground around it.
    let members = vec![beam, circle(12.0, 0.0, 0.1)];
    for (joint, height) in [(JointType::Separate, 0.5), (JointType::Bolted, 3.0)] {
        let joint = join(PartId::Member(0), PartId::Anchor(1), joint);
        let analysis = analyse_joined(members.clone(), vec![joint], blocks()).unwrap();
        let loaded = analysis.under(&[load(12.0, 0.6, 1e3)]).unwrap();
        assert_within(loaded.standing[0].unwrap().position[1], height, 1e-6);
    }
}

#[test]
fn a_road_surface_adds_its_weight_along_the_top() {
    // Up a slope, then down a curve on the other side, with an end that faces up.
    let slope = straight(MaterialId::Timber, &[(-13.0, 0.0, 0.5), (0.0, 5.0, 1.5)]);
    let curve = member(
        MaterialId::Timber,
        CurveType::Smooth,
        &[(-12.0, 0.0, 1.0), (0.0, 3.0, 1.0), (12.0, 0.0, 1.0)],
    );
    let blocks = || vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let weight = |member: &Member, road| {
        let member = Member {
            road,
            ..member.clone()
        };
        let analysis = analyse(vec![member], blocks()).unwrap();
        let [weight] = analysis.under_own_weight().weights[..] else {
            panic!("one member has one weight");
        };
        (-weight.newtons[1] / GRAVITY, analysis.mesh())
    };
    // The top of the slope spreads away from its middle line by half the change in height.
    let along = 13f64.hypot(5.0);
    // A circle through the three points has a radius of 25.5 m. Its top is half a metre further out.
    let arc = 2.0 * (12.0f64 / 25.5).asin() * 26.0;
    for (member, top) in [(slope, along.hypot(0.5)), (curve, arc)] {
        let (bare, mesh) = weight(&member, false);
        assert!(mesh.road.is_empty());
        let (paved, mesh) = weight(&member, true);
        assert_within(paved - bare, ROAD_MASS * top * WIDTH, 0.005);
        let length: f64 = (mesh.road.iter())
            .map(|&[a, b]| {
                let [a, b] = [mesh.nodes[a], mesh.nodes[b]];
                (a[0] - b[0]).hypot(a[1] - b[1])
            })
            .sum();
        assert_within(length, top, 0.005);
    }
}

#[test]
fn no_road_surface_lies_in_the_hole_for_a_circle() {
    let blocks = || vec![block(-13.0, -11.0, 0.0, 3.0), block(11.0, 13.0, 0.0, 3.0)];
    let weight = |radius: f64, road| {
        let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
        let circles = [-12.0, 0.0, 12.0].map(|x| circle(x, 0.0, radius));
        let members = [vec![Member { road, ..beam }], circles.to_vec()].concat();
        let analysis = analyse(members, blocks()).unwrap();
        -analysis.under_own_weight().weights[0].newtons[1] / GRAVITY
    };
    for radius in [0.1, 0.3] {
        let surface = weight(radius, true) - weight(radius, false);
        assert_within(surface, ROAD_MASS * 26.0 * WIDTH, 1e-6);
    }
}

#[test]
fn a_road_surface_is_not_counted_twice() {
    let ends = || vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let weight = |members: Vec<Member>| {
        let analysis = analyse(members, ends()).unwrap();
        let weights = analysis.under_own_weight().weights;
        -weights.iter().map(|w| w.newtons[1]).sum::<f64>() / GRAVITY
    };
    let added = |mut members: Vec<Member>| {
        let bare = weight(members.clone());
        members[0].road = true;
        weight(members) - bare
    };
    // On a member that shares its material with another in the same place.
    let beam = straight(MaterialId::Steel, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let full = ROAD_MASS * 26.0 * WIDTH;
    assert_within(added(vec![beam.clone(), beam.clone()]), full, 0.005);
    // Where a member folds back over itself, only its outside has a surface: the upper arm is on top.
    let folded = straight(
        MaterialId::Steel,
        &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0), (-13.0, 0.4, 1.0)],
    );
    let top = added(vec![folded]) / (ROAD_MASS * WIDTH);
    assert!((25.5..27.5).contains(&top), "{top}");
}

#[test]
fn a_member_that_can_turn_on_its_only_circle_is_not_held() {
    let beam = straight(MaterialId::Steel, &[(-4.0, 0.0, 1.0), (8.0, 0.0, 1.0)]);
    let ground = vec![block(-6.0, -2.0, 0.0, 3.0)];
    let error = analyse(vec![beam, circle(-3.0, 0.0, 0.2)], ground).err();
    assert_eq!(error, Some(SimError::NotHeld { member: 0 }));
}

fn total(forces: &[OutsideForce]) -> [f64; 2] {
    [0, 1].map(|c| forces.iter().map(|f| f.newtons[c]).sum())
}

#[test]
fn the_ground_holds_up_a_loaded_beam_as_statics_says() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let blocks = vec![block(-13.0, -11.0, 0.0, 3.0), block(11.0, 13.0, 0.0, 3.0)];
    let members = vec![beam, circle(-12.0, 0.0, 0.1), circle(12.0, 0.0, 0.1)];
    let analysis = analyse(members, blocks).unwrap();
    let mass = 20e3;
    let result = analysis.under(&[load(6.0, 0.5, mass)]).unwrap().result;

    let own = MaterialId::Timber.properties().density * GRAVITY * 26.0 * WIDTH;
    assert_eq!(result.weights.len(), 3);
    let weight = result.weights[0];
    // Less the holes for the circles.
    assert_within(weight.newtons[1], -own, 0.003);
    let carried = -total(&result.weights)[1];
    assert!(weight.at[0].hypot(weight.at[1]) < 1e-3);
    // It sinks with the beam, though less than its middle does.
    let middle = result.displacements[node_at(&analysis.mesh(), 0, 0.0, 0.0)][1];
    assert!((0.4..0.9).contains(&(weight.shift[1] / middle)));

    let [left, right] = result.ground[..] else {
        panic!("one force from each block");
    };
    for (circle, force, x) in [(1, left, -12.0), (2, right, 12.0)] {
        // The circle rests on the bottom of its hole.
        assert!((force.at[0] - x).abs() < 0.01 && (-0.11..-0.05).contains(&force.at[1]));
        let moved = result.displacements[node_at(&analysis.mesh(), circle, x, 0.0)];
        assert!(moved[1] != 0.0 && (force.shift[1] / moved[1] - 1.0).abs() < 0.15);
        // The circles are 24 m apart, so each takes more of a load that is nearer.
        let share = (12.0 + x.signum() * 6.0) / 24.0;
        assert_within(
            force.newtons[1],
            carried / 2.0 + share * mass * GRAVITY,
            0.001,
        );
    }
    // They push it in from both sides or not at all, and just as hard.
    assert!((left.newtons[0] + right.newtons[0]).abs() < 1e-6 * own);
}

#[test]
fn a_flat_arch_pushes_outwards_against_the_ground() {
    // A three-pinned arch would push with wL²/8f. Built in, a slender one comes close.
    let (half, rise) = (12.0f64, 4.0f64);
    let points: Vec<_> = (-6..=6)
        .map(|i| {
            let x = f64::from(i) * 2.0;
            (x, rise * (1.0 - (x / half).powi(2)), 0.3)
        })
        .collect();
    let arch = member(MaterialId::Steel, CurveType::Smooth, &points);
    let blocks = vec![block(-14.0, -11.0, 0.0, 3.0), block(11.0, 14.0, 0.0, 3.0)];
    let (_, result) = own_weight(vec![arch], blocks);
    let [left, right] = result.ground[..] else {
        panic!("one force from each block");
    };
    let own = -total(&result.weights)[1];
    assert!(left.newtons[0] > 0.0 && right.newtons[0] < 0.0);
    assert_within(left.newtons[0], own * 2.0 * half / (8.0 * rise), 0.15);
    for force in [left, right] {
        assert_within(force.newtons[1], own / 2.0, 1e-3);
    }
}

/// Two parts that slide, in the only joint they have, with the space kept by one of them.
fn slide(a: PartId, b: PartId, kept: PartId) -> JointSetting {
    join(a, b, JointType::Slide { kept: Some(kept) })
}

#[test]
fn a_beam_that_slides_on_its_banks_is_freely_supported() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    // The beam lies half its height deep in each bank. Only the left one also has a wall at its
    // end, which keeps it from sliding away.
    let blocks = vec![block(-13.5, -11.0, -1.5, 3.0), block(11.0, 13.0, -1.5, 3.0)];
    let slides = [0, 1].map(|i| slide(PartId::Member(0), PartId::Anchor(i), PartId::Member(0)));
    let analysis = analyse_joined(vec![beam], slides.to_vec(), blocks).unwrap();
    let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());
    let timber = MaterialId::Timber.properties();
    let weight = timber.density * GRAVITY;
    assert_within(total(&result.ground)[1], 26.0 * weight * WIDTH, 1e-6);
    assert!(result.ground[0].newtons[0].abs() < 1e-3 * result.ground[0].newtons[1]);
    // It bends down and turns, so it rests on the inner edges of the banks, and its ends lift.
    assert_within(result.ground[1].at[0], 11.0, 0.01);
    assert!(result.displacements[node_at(&mesh, 0, 13.0, 0.5)][1] > 0.0);
    let gap = 22.0f64;
    let moment = weight * (gap * gap / 8.0 - 2.0 * 2.0 / 2.0);
    let stress = result.stress[node_at(&mesh, 0, 0.0, -0.5)].signed() * timber.tensile_strength;
    // The edges carry it over the first few centimetres, so it spans a little further.
    assert_within(stress, moment * 6.0, 0.03);
}

#[test]
fn the_part_that_is_not_kept_is_cut_back() {
    // A beam that ends inside a bank, half of its height deep.
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let blocks = || {
        let left = block(-13.5, -11.0, -1.5, 3.0);
        vec![left, block(11.0, 13.5, -1.5, 3.0)]
    };
    let weight = |kept_by_ground: bool| {
        let slides = [0, 1].map(|i| {
            let (beam, ground) = (PartId::Member(0), PartId::Anchor(i));
            slide(beam, ground, if kept_by_ground { ground } else { beam })
        });
        let analysis = analyse_joined(vec![beam.clone()], slides.to_vec(), blocks()).unwrap();
        let result = analysis.under_own_weight();
        let held = total(&result.ground)[1];
        assert_within(held, -total(&result.weights)[1], 1e-6);
        held / (MaterialId::Timber.properties().density * GRAVITY * WIDTH)
    };
    assert_within(weight(false), 26.0, 1e-6);
    // Two metres long at each end.
    assert_within(weight(true), 26.0 - 2.0 * 2.0 * 0.5, 0.005);
}

#[test]
fn a_beam_glued_to_its_banks_is_built_in() {
    // Its lower half is in each bank, which it keeps.
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let blocks = || vec![block(-13.0, -11.0, -1.5, 3.0), block(11.0, 13.0, -1.5, 3.0)];
    let result = |joint: fn(PartId) -> JointType| {
        let joints = [0, 1].map(|i| {
            let beam = PartId::Member(0);
            join(beam, PartId::Anchor(i), joint(beam))
        });
        let analysis = analyse_joined(vec![beam.clone()], joints.to_vec(), blocks()).unwrap();
        let middle = node_at(&analysis.mesh(), 0, 0.0, 0.0);
        let result = analysis.under_own_weight();
        (-result.displacements[middle][1], result)
    };
    let (sag, glued) = result(|beam| JointType::Glued { kept: Some(beam) });
    let weight = 26.0 * MaterialId::Timber.properties().density * GRAVITY * WIDTH;
    assert_eq!(glued.ground.len(), 2);
    assert_within(total(&glued.ground)[1], weight, 1e-6);
    // Each bond says which joint it is in, and is a long way from its limit.
    let joints: Vec<usize> = glued.bonds.iter().map(|bond| bond.joint).collect();
    assert_eq!(joints, [0, 1]);
    for bond in &glued.bonds {
        assert!(
            bond.left == 1.0 && (0.01..0.5).contains(&bond.used),
            "{bond:?}"
        );
    }
    // As far as one that is bolted all over. One that only rests sags five times as far.
    let analysis = analyse(vec![beam.clone()], blocks()).unwrap();
    let bolted =
        -analysis.under_own_weight().displacements[node_at(&analysis.mesh(), 0, 0.0, 0.0)][1];
    assert_within(sag, bolted, 0.15);
}

#[test]
fn a_part_that_only_rests_can_tip_over_or_be_lifted_off() {
    // Lies loose on a bank, with a wall at its left end, and hangs over by a little less than half.
    let beam = |to: f64| straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (to, 0.0, 1.0)]);
    let stands = |to: f64| {
        let rests = slide(PartId::Member(0), PartId::Anchor(0), PartId::Member(0));
        analyse_joined(
            vec![beam(to)],
            vec![rests],
            vec![block(-13.5, -3.0, -1.5, 3.0)],
        )
        .map(|_| ())
    };
    assert_eq!(stands(6.0), Ok(()));
    assert_eq!(stands(8.0), Err(SimError::NotHeld { member: 0 }));
}

#[test]
fn a_member_is_cut_in_two_by_one_that_goes_through_it() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let post = straight(MaterialId::Timber, &[(0.0, -5.0, 1.0), (0.0, 5.0, 1.0)]);
    let blocks = vec![
        block(-16.0, -10.0, 0.0, 3.0),
        block(10.0, 16.0, 0.0, 3.0),
        block(-2.0, 2.0, -5.0, 2.0),
    ];
    let (across, up) = (PartId::Member(0), PartId::Member(1));
    let through = slide(across, up, up);
    let members = vec![beam, post];
    let merged = analyse_joined(members.clone(), vec![], blocks.clone()).unwrap();
    let analysis = analyse_joined(members, vec![through], blocks).unwrap();
    let result = analysis.under_own_weight();
    let volume =
        -total(&result.weights)[1] / (MaterialId::Timber.properties().density * GRAVITY * WIDTH);
    assert_within(volume, 26.0 + 10.0 - 1.0, 1e-3);
    // The halves can drop beside the post, which the whole beam could not.
    assert!(analysis.sag() > 5.0 * merged.sag());
}

/// A steel beam lies in a notch a few centimetres deep in each bank, whose ends hold it.
#[test]
fn a_shallow_notch_stops_a_beam_that_slides() {
    for height in [0.5, 0.6, 0.8] {
        let beam = straight(
            MaterialId::Steel,
            &[(-14.0, 0.2, height), (14.0, 0.2, height)],
        );
        let banks = vec![block(-16.0, -10.0, -1.5, 3.0), block(10.0, 16.0, -1.5, 3.0)];
        let slides = [0, 1].map(|i| slide(PartId::Member(0), PartId::Anchor(i), PartId::Member(0)));
        let analysis = analyse_joined(vec![beam], slides.to_vec(), banks);
        assert!(analysis.is_ok(), "{:?} at {height}", analysis.err());
    }
}

#[test]
fn a_part_inside_another_keeps_its_space() {
    let beam = |half: f64, height: f64| {
        straight(
            MaterialId::Timber,
            &[(-half, 0.0, height), (half, 0.0, height)],
        )
    };
    let banks = vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    let inside = slide(PartId::Member(0), PartId::Member(1), PartId::Member(0));
    let analysis =
        analyse_joined(vec![beam(13.0, 1.0), beam(3.0, 0.5)], vec![inside], banks).unwrap();
    assert!(!analysis.mesh().members[1].is_empty());
    // Neither is there twice. The mesh is too coarse for the thin layer under the inner one.
    let weight = -total(&analysis.under_own_weight().weights)[1];
    let expected = MaterialId::Timber.properties().density * GRAVITY * WIDTH * 26.0;
    assert_within(weight, expected, 0.06);
}

/// Small steps through many designs, to find what no one thought of.
#[test]
fn what_slides_is_held_up_by_as_much_as_it_weighs() {
    let mut held = 0;
    for case in 0..60 {
        let share = |step: usize| ((case * step) % 60) as f64 / 60.0;
        let material = [MaterialId::Steel, MaterialId::Timber, MaterialId::Concrete][case % 3];
        let height = 0.4 + share(7);
        let beam = Member {
            curve: CurveType::Smooth,
            ..straight(
                material,
                &[
                    (-14.0, 0.2, height),
                    (0.0, 3.0 * share(11), height),
                    (14.0, 0.2, height),
                ],
            )
        };
        let foot = 4.0 * share(13) - 2.0;
        let post = straight(
            material,
            &[
                (foot, -7.5, 1.0),
                (4.0 * share(17) - 2.0, 1.5 * share(29), 0.5 + share(23)),
            ],
        );
        let (beam_id, post_id) = (PartId::Member(0), PartId::Member(1));
        let ground = |i: usize| PartId::Anchor(i);
        let pick = |bit: usize, a, b| slide(a, b, if case >> bit & 1 == 0 { a } else { b });
        let analysis = analyse_joined(
            vec![beam, post],
            vec![
                pick(0, beam_id, post_id),
                pick(1, beam_id, ground(0)),
                pick(2, beam_id, ground(1)),
                pick(3, post_id, ground(2)),
            ],
            vec![
                block(-16.0, -10.0, -1.5, 3.0),
                block(10.0, 16.0, -1.5, 3.0),
                block(-3.0, 3.0, -8.0, 2.0),
            ],
        );
        let result = match analysis {
            Ok(analysis) => analysis.under_own_weight(),
            Err(SimError::NotHeld { .. }) => continue,
            Err(error) => panic!("{error} in case {case}"),
        };
        held += 1;
        let ([_, weight], [aside, up]) = (total(&result.weights), total(&result.ground));
        assert!(
            (up + weight).abs() < -1e-4 * weight,
            "{up} and {weight} in {case}"
        );
        assert!(aside.abs() < -1e-4 * weight, "{aside} aside in {case}");
    }
    assert!(held > 20, "only {held} stand");
}

#[test]
fn the_edge_of_a_cut_is_not_road() {
    // The post stands in a notch in the underside of the deck, on ground of its own.
    let deck = Member {
        road: true,
        ..straight(MaterialId::Timber, &[(-13.0, 0.0, 2.0), (13.0, 0.0, 2.0)])
    };
    let post = straight(MaterialId::Timber, &[(0.0, -6.0, 2.0), (0.0, 0.0, 2.0)]);
    let blocks = vec![
        block(-16.0, -10.0, 0.0, 4.0),
        block(10.0, 16.0, 0.0, 4.0),
        block(-3.0, 3.0, -7.0, 3.0),
    ];
    let notch = slide(PartId::Member(0), PartId::Member(1), PartId::Member(1));
    let analysis = analyse_joined(vec![deck, post], vec![notch], blocks).unwrap();
    let mesh = analysis.mesh();
    assert!(!mesh.road.is_empty());
    for &node in mesh.road.iter().flatten() {
        assert_within(mesh.nodes[node][1], 1.0, 1e-9);
    }
    let length: f64 = (mesh.road.iter())
        .map(|&[a, b]| (mesh.nodes[a][0] - mesh.nodes[b][0]).abs())
        .sum();
    assert_within(length, 26.0, 1e-9);
}

#[test]
fn no_road_lies_under_what_is_let_into_it() {
    let deck = |road| Member {
        road,
        ..straight(MaterialId::Timber, &[(-13.0, 0.0, 2.0), (13.0, 0.0, 2.0)])
    };
    let ends = || vec![block(-16.0, -10.0, 0.0, 4.0), block(10.0, 16.0, 0.0, 4.0)];
    // A block of 10 m that lies a little, or deeper, in the top of the deck.
    for deep in [0.1, 0.5] {
        let y = 1.5 - deep;
        let on_top = straight(MaterialId::Timber, &[(-5.0, y, 1.0), (5.0, y, 1.0)]);
        let weight = |road| {
            let slide = slide(PartId::Member(0), PartId::Member(1), PartId::Member(1));
            let members = vec![deck(road), on_top.clone()];
            let analysis = analyse_joined(members, vec![slide], ends()).unwrap();
            let weights = analysis.under_own_weight().weights;
            -weights.iter().map(|w| w.newtons[1]).sum::<f64>() / GRAVITY
        };
        // To within a quarter of an element at each end of the block.
        let added = weight(true) - weight(false);
        assert_within(added, ROAD_MASS * 16.0 * WIDTH, 0.03);
    }
}

/// However deep it lies in the other bank, one bank alone holds the beam.
#[test]
fn a_beam_that_one_bank_holds_never_falls_off_the_other() {
    for case in 0..60 {
        let (height, level) = (
            0.3 + 0.1 * (case / 10) as f64,
            0.05 * (case % 10) as f64 - 0.35,
        );
        let beam = straight(
            MaterialId::Steel,
            &[(-14.0, level, height), (14.0, level, height)],
        );
        let banks = vec![block(-16.0, -10.0, -1.5, 3.0), block(10.0, 16.0, -1.5, 3.0)];
        let slides = slide(PartId::Member(0), PartId::Anchor(0), PartId::Anchor(0));
        let analysis = analyse_joined(vec![beam], vec![slides], banks);
        assert!(
            analysis.is_ok(),
            "{:?} at {level}, {height} deep",
            analysis.err()
        );
    }
}

#[test]
fn a_post_leaves_the_thin_end_of_a_deck_that_it_cuts() {
    let deck = straight(
        MaterialId::Timber,
        &[
            (-14.0, 0.0, 1.5),
            (0.0, 0.0, 1.5),
            (1.0, 0.0, 0.5),
            (14.0, 0.0, 0.5),
        ],
    );
    let post = straight(MaterialId::Timber, &[(2.0, -7.5, 0.6), (2.0, 3.0, 0.6)]);
    let banks = vec![
        block(-16.0, -10.0, -1.5, 3.0),
        block(10.0, 16.0, -1.5, 3.0),
        block(-2.0, 8.0, -8.0, 2.0),
    ];
    let slides = slide(PartId::Member(0), PartId::Member(1), PartId::Member(1));
    let analysis = analyse_joined(vec![deck, post], vec![slides], banks).unwrap();
    let volume = 21.0 + 1.0 + 6.5 - 0.6 * 0.5 + 0.6 * 10.5;
    let weight = -total(&analysis.under_own_weight().weights)[1];
    let expected = MaterialId::Timber.properties().density * GRAVITY * WIDTH * volume;
    assert_within(weight, expected, 0.01);
}

#[test]
fn of_two_that_are_the_same_the_chosen_one_is_kept() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let banks = vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)];
    for kept in 0..2 {
        let slides = slide(PartId::Member(0), PartId::Member(1), PartId::Member(kept));
        let beams = vec![beam.clone(), beam.clone()];
        let analysis = analyse_joined(beams, vec![slides], banks.clone()).unwrap();
        assert!(!analysis.mesh().members[kept].is_empty());
        assert!(analysis.mesh().members[1 - kept].is_empty());
    }
}

fn circle(x: f64, y: f64, radius: f64) -> Member {
    member(
        MaterialId::Steel,
        CurveType::Circle,
        &[(x, y, 2.0 * radius)],
    )
}

#[test]
fn beam_on_two_circles_turns_freely_at_its_ends() {
    let blocks = || vec![block(-13.0, -11.0, 0.0, 3.0), block(11.0, 13.0, 0.0, 3.0)];
    let timber = MaterialId::Timber.properties();
    for radius in [0.1, 0.2, 0.35] {
        let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
        let members = vec![beam, circle(-12.0, 0.0, radius), circle(12.0, 0.0, radius)];
        let analysis = analyse(members, blocks()).unwrap();
        let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());
        // As if hung from the middle of each circle.
        let weight = timber.density * GRAVITY;
        let moment = weight * (24.0f64.powi(2) / 8.0 - 0.5);
        let bottom = node_at(&mesh, 0, 0.0, -0.5);
        let stress = result.stress[bottom].signed() * timber.tensile_strength;
        assert_within(stress, moment * 6.0, 0.02);
        let ([_, weighs], [aside, up]) = (total(&result.weights), total(&result.ground));
        assert_within(up, -weighs, 1e-4);
        assert!(aside.abs() < 1e-4 * up);
    }
}

#[test]
fn a_smaller_circle_presses_harder() {
    // A bar hangs from a circle in the ground.
    let timber = MaterialId::Timber.properties();
    for radius in [0.1, 0.2, 0.3] {
        let bar = straight(MaterialId::Timber, &[(0.0, 1.0, 1.4), (0.0, -9.0, 1.4)]);
        let hung = 14.0 * WIDTH * timber.density * GRAVITY;
        let ground = vec![block(-3.0, 3.0, 0.5, 3.0)];
        let analysis = analyse(vec![bar, circle(0.0, 0.0, radius)], ground).unwrap();
        let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());
        // The bar rests on the top of the circle. In a hole that fits, without friction, the push
        // goes with the cosine of the angle from there.
        let top = node_at(&mesh, 0, 0.0, radius);
        let pressed = -result.stress[top].signed() * timber.compressive_strength;
        // Steel presses a little less than that in the middle, as it does not give way with the wood.
        let expected = 4.0 * hung / (std::f64::consts::PI * 2.0 * radius * WIDTH);
        assert_within(pressed, 0.85 * expected, 0.05);
        // Next to the circle the bar is pulled well above its mean there.
        let side = result.stress[node_at(&mesh, 0, radius, 0.0)].signed();
        let mean = hung / ((1.4 - 2.0 * radius) * WIDTH);
        assert!(side * timber.tensile_strength > 2.0 * mean);
    }
}

#[test]
fn a_loose_circle_rests_behind_a_member_that_was_cut() {
    // The first beam makes room for the ground, so the elements after it have other numbers.
    let beam = |y: f64, height: f64| {
        straight(MaterialId::Timber, &[(-13.0, y, height), (13.0, y, height)])
    };
    let members = vec![
        beam(3.8, 0.2),
        beam(0.0, 1.0),
        circle(-12.0, 0.0, 0.2),
        circle(12.0, 0.0, 0.2),
    ];
    let slide = |x: f64, anchor| JointSetting {
        between: [PartId::Member(0), PartId::Anchor(anchor)],
        near: Point { x, y: 3.75 },
        joint: JointType::Slide {
            kept: Some(PartId::Anchor(anchor)),
        },
    };
    let joints = vec![slide(-12.0, 0), slide(12.0, 1)];
    let ground = vec![block(-14.0, -11.0, 1.8, 4.0), block(11.0, 14.0, 1.8, 4.0)];
    let analysis = analyse_joined(members, joints, ground).unwrap();
    let result = analysis.under_own_weight();
    let ([_, weighs], [_, up]) = (total(&result.weights), total(&result.ground));
    assert_within(up, -weighs, 1e-4);
}

#[test]
fn members_that_share_a_circle_turn_about_it() {
    // Two bars that lean on each other at a circle, with another circle in each foot.
    let bar = |side: f64| {
        straight(
            MaterialId::Timber,
            &[(side * 6.6, -0.6, 0.6), (-side * 0.6, 6.6, 0.6)],
        )
    };
    let members = vec![
        bar(-1.0),
        bar(1.0),
        circle(-6.0, 0.0, 0.15),
        circle(6.0, 0.0, 0.15),
        circle(0.0, 6.0, 0.15),
    ];
    let feet = vec![block(-8.0, -5.0, 0.8, 3.0), block(5.0, 8.0, 0.8, 3.0)];
    let analysis = analyse(members, feet).unwrap();
    let result = analysis.under_own_weight();
    // Each bar leans on the other with half its weight, and carries half of the circle at the top.
    let weights: Vec<f64> = result.weights.iter().map(|w| -w.newtons[1]).collect();
    let push = (weights[0] + weights[4]) / 2.0;
    let up = (weights.iter().sum::<f64>()) / 2.0;
    for (foot, side) in result.ground.iter().zip([1.0, -1.0]) {
        assert_within(side * foot.newtons[0], push, 1e-3);
        assert_within(foot.newtons[1], up, 5e-3);
    }
}

#[test]
fn ground_that_is_thinner_than_what_it_holds_carries_all_of_it() {
    let beam = straight(MaterialId::Timber, &[(-13.0, 0.0, 4.0), (13.0, 0.0, 4.0)]);
    let ledges = vec![block(-14.0, -10.0, -1.0, 1.0), block(10.0, 14.0, -1.0, 1.0)];
    let (_, result) = own_weight(vec![beam], ledges);
    let ([_, weighs], [_, up]) = (total(&result.weights), total(&result.ground));
    assert_within(up, -weighs, 1e-6);
}

/// How hard the glue of a member could be pulled off the only bank, in newtons.
fn strength_of_glue(members: Vec<Member>, joints: Vec<JointSetting>, bank: Anchor) -> f64 {
    let site = Site {
        anchors: vec![bank],
        ..Site::default()
    };
    let run = TestRun::new(
        &Structure {
            members,
            joints,
            ..Structure::default()
        },
        &site,
        WIDTH,
    )
    .unwrap();
    let [bond] = &run.structure().model().bonds[..] else {
        panic!("one bond");
    };
    let stiffness: f64 = bond.spots.iter().map(|s| s.tie.stiffness.xx).sum();
    stiffness * bond.limit
}

#[test]
fn glue_covers_the_whole_edge_of_a_slanted_part() {
    // A strut at 30° that ends in a bank, which keeps the space.
    let (sin, cos) = 30f64.to_radians().sin_cos();
    let kept = PartId::Anchor(0);
    for shift in [0.0, 0.1, 0.25] {
        let at = |along: f64| (shift + along * cos, along * sin, 1.0);
        let strut = straight(MaterialId::Timber, &[at(-1.5), at(8.0)]);
        let glued = join(
            PartId::Member(0),
            kept,
            JointType::Glued { kept: Some(kept) },
        );
        let bank = block(-10.0, 10.0, -1.5, 3.0);
        // It meets the ground over twice its height.
        let strength = strength_of_glue(vec![strut], vec![glued], bank);
        assert_within(strength, 10e6 * 2.0 * WIDTH, 0.01);
    }
}

#[test]
fn glue_that_a_third_part_cuts_away_holds_nothing() {
    // A beam lies glued on a bank, a little way in, and a post stands through it.
    let (beam, post, bank) = (PartId::Member(0), PartId::Member(1), PartId::Anchor(0));
    for (x, width, left) in [(0.0, 2.0, 4.0), (1.0, 4.0, 2.0), (1.5, 3.0, 3.0)] {
        let lying = straight(MaterialId::Timber, &[(-3.0, 0.4, 1.0), (3.0, 0.4, 1.0)]);
        let standing = straight(MaterialId::Steel, &[(x, -1.0, width), (x, 3.0, width)]);
        let joints = vec![
            join(beam, bank, JointType::Glued { kept: Some(bank) }),
            slide(beam, post, post),
            slide(post, bank, bank),
        ];
        let strength =
            strength_of_glue(vec![lying, standing], joints, block(-10.0, 10.0, -1.5, 3.0));
        assert_within(strength, 10e6 * left * WIDTH, 0.06);
    }
}

#[test]
fn glue_on_what_is_let_into_the_ground_is_not_glue_on_the_ground() {
    // As before, but the post is let into the bank and glued there, and bolted to the beam.
    let (beam, post, bank) = (PartId::Member(0), PartId::Member(1), PartId::Anchor(0));
    for slope in [0.0, 0.3] {
        for (x, width, left) in [
            (0.0, 2.0, 4.0),
            (0.0, 3.0, 3.0),
            (1.0, 3.0, 3.0),
            (1.0, 4.0, 2.0),
        ] {
            let along = |x: f64, y: f64, height: f64| (x, y + slope * x, height);
            let lying = straight(
                MaterialId::Timber,
                &[along(-3.0, 0.4, 1.0), along(3.0, 0.4, 1.0)],
            );
            let standing = straight(MaterialId::Steel, &[(x, -2.0, width), (x, 3.0, width)]);
            let ground = Anchor {
                body: straight(
                    MaterialId::Concrete,
                    &[along(-10.0, -3.0, 6.0), along(10.0, -3.0, 6.0)],
                ),
                goes_on: None,
            };
            let joints = vec![
                join(beam, bank, JointType::Glued { kept: Some(bank) }),
                join(beam, post, JointType::Bolted),
                join(post, bank, JointType::Glued { kept: None }),
            ];
            let site = Site {
                anchors: vec![ground],
                ..Site::default()
            };
            let members = vec![lying, standing];
            let run = TestRun::new(
                &Structure {
                    members,
                    joints,
                    ..Structure::default()
                },
                &site,
                WIDTH,
            )
            .unwrap();
            // Bolts come first, then glue in the order of the joints.
            let [_, bond, _] = &run.structure().model().bonds[..] else {
                panic!("three bonds");
            };
            let stiffness: f64 = bond.spots.iter().map(|s| s.tie.stiffness.xx).sum();
            let length = left * 1f64.hypot(slope);
            // Within one of about twenty places along the edge.
            assert_within(stiffness * bond.limit, 10e6 * length * WIDTH, 0.06);
        }
    }
}

#[test]
fn bolts_through_what_is_cut_away_are_no_bond() {
    // A timber beam ends in a post that keeps the space. A piece in the post is bolted to that end.
    let post = straight(MaterialId::Steel, &[(0.0, -5.0, 2.0), (0.0, 1.0, 2.0)]);
    let beam = straight(MaterialId::Timber, &[(-0.2, 0.0, 0.5), (6.0, 0.0, 0.5)]);
    let piece = straight(MaterialId::Steel, &[(-0.5, 0.0, 0.3), (0.3, 0.0, 0.3)]);
    let kept = Some(PartId::Member(0));
    let glued = join(
        PartId::Member(0),
        PartId::Member(1),
        JointType::Glued { kept },
    );
    let bank = block(-3.0, 3.0, -5.5, 3.0);
    let analysis = analyse_joined(vec![post, beam, piece], vec![glued], vec![bank]).unwrap();
    let result = analysis.under_own_weight();
    assert_eq!(result.bonds.len(), 1, "{:?}", result.bonds);
    assert_eq!(result.bonds[0].left, 1.0);
}

/// How far a design sags that must be held up by as much as it weighs.
fn sag_of_what_is_held(members: Vec<Member>, joints: Vec<JointSetting>, anchor: Anchor) -> f64 {
    let analysis = analyse_joined(members, joints, vec![anchor]).unwrap();
    let result = analysis.under_own_weight();
    let ([_, weighs], [_, up]) = (total(&result.weights), total(&result.ground));
    assert_within(up, -weighs, 1e-6);
    analysis.sag()
}

#[test]
fn what_is_bolted_to_the_ground_leaves_none_of_it_unable_to_hold() {
    let post = |height, top| {
        straight(
            MaterialId::Timber,
            &[(0.0, -5.0, height), (0.0, top, height)],
        )
    };
    let pier = |half: f64| block(-half, half, -2.0, 4.0);
    // Through the whole pier, wider than it, and just as wide and high.
    let same = straight(MaterialId::Timber, &[(-1.0, -2.0, 4.0), (1.0, -2.0, 4.0)]);
    for (member, half) in [(post(1.0, 4.0), 1.0), (post(3.0, 4.0), 1.0), (same, 1.0)] {
        let sag = sag_of_what_is_held(vec![member], vec![], pier(half));
        assert!(sag < 1e-3, "{sag}");
    }
    // Two that take up all of it between them.
    let halves =
        [-1.0, 1.0].map(|x| straight(MaterialId::Timber, &[(x, -5.0, 2.0), (x, 4.0, 2.0)]));
    let sag = sag_of_what_is_held(halves.into(), vec![], pier(2.0));
    assert!(sag < 1e-3, "{sag}");
}

#[test]
fn a_post_on_the_ground_stays_held_where_a_deck_is_bolted_down() {
    let deck = straight(MaterialId::Steel, &[(-3.0, -0.5, 1.0), (3.0, -0.5, 1.0)]);
    let post = straight(MaterialId::Timber, &[(0.0, -0.5, 1.0), (0.0, 4.0, 1.0)]);
    let ground = PartId::Anchor(0);
    let joints = vec![
        join(PartId::Member(0), PartId::Member(1), JointType::Separate),
        join(
            PartId::Member(1),
            ground,
            JointType::Glued { kept: Some(ground) },
        ),
    ];
    let sag = sag_of_what_is_held(vec![deck, post], joints, block(-5.0, 5.0, -2.0, 4.0));
    assert!(sag < 1e-3, "{sag}");
}

#[test]
fn what_is_bolted_to_the_ground_takes_none_of_it_beside_a_member_that_does() {
    let site = || block(-14.0, -10.0, -2.0, 4.0);
    let beam = straight(MaterialId::Steel, &[(-13.0, -0.5, 1.0), (-11.5, -0.5, 1.0)]);
    let post = straight(MaterialId::Timber, &[(-10.7, -2.0, 1.0), (-10.7, 4.0, 1.0)]);
    let (beam_id, post_id, ground) = (PartId::Member(0), PartId::Member(1), PartId::Anchor(0));
    let area_with = |joint| {
        let joints = vec![
            join(beam_id, ground, joint),
            join(
                post_id,
                ground,
                JointType::Glued {
                    kept: Some(post_id),
                },
            ),
        ];
        let structure = Structure {
            members: vec![beam.clone(), post.clone()],
            joints,
            ..Structure::default()
        };
        let anchors = vec![site()];
        let run = TestRun::new(
            &structure,
            &Site {
                anchors,
                ..Site::default()
            },
            WIDTH,
        )
        .unwrap();
        let model = run.structure().model();
        (0..model.mesh.elements.len())
            .map(|e| {
                let [a, b, c, d] =
                    [0, 1, 2, 3].map(|n| model.mesh.nodes[model.mesh.elements[e].nodes[n]]);
                ((c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0])) / 2.0
            })
            .sum::<f64>()
    };
    assert_within(
        area_with(JointType::Bolted),
        area_with(JointType::Separate),
        1e-9,
    );
}

#[test]
fn the_ground_above_what_goes_through_it_still_holds() {
    // A beam through a bank, a metre below its top, and a post that stands above it.
    let concrete = Anchor {
        body: straight(
            MaterialId::Concrete,
            &[(-10.0, -2.0, 4.0), (10.0, -2.0, 4.0)],
        ),
        goes_on: None,
    };
    let beam = straight(MaterialId::Timber, &[(-12.0, -1.5, 1.0), (12.0, -1.5, 1.0)]);
    let post = straight(MaterialId::Timber, &[(0.0, -0.5, 1.0), (0.0, 4.0, 1.0)]);
    let analysis = analyse(vec![beam, post], vec![concrete]).unwrap();
    let result = analysis.under_own_weight();
    let ([_, weighs], [_, up]) = (total(&result.weights), total(&result.ground));
    assert_within(up, -weighs, 1e-6);
    assert!(analysis.sag() < 1e-3, "{}", analysis.sag());
}
