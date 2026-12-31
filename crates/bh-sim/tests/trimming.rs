//! Designs that parts have been cut away from, against others drawn without those parts and against
//! beam theory.

use bh_model::{
    Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Placement, Point,
    ROAD_MASS, Site, Station, Structure, joints, toggle_trim,
};
use bh_sim::{Analysis, OwnWeightOnly, TestRun};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;

fn member(curve: CurveType, height: f64, points: &[(f64, f64)]) -> Member {
    let station = |&(x, y): &(f64, f64)| Station {
        position: Point { x, y },
        height,
    };
    Member {
        road: false,
        placement: Placement::default(),
        material: MaterialId::Timber,
        curve,
        stations: points.iter().map(station).collect(),
    }
}

fn straight(height: f64, points: &[(f64, f64)]) -> Member {
    member(CurveType::Straight, height, points)
}

/// Held underneath, with its middle at `y`.
fn block(from: f64, to: f64, y: f64, height: f64) -> Anchor {
    Anchor {
        body: Member {
            material: MaterialId::Steel,
            ..straight(height, &[(from, y), (to, y)])
        },
        goes_on: None,
    }
}

/// Members that ignore each other, though not the ground, less the parts at these places.
fn trimmed(members: Vec<Member>, site: &Site, places: &[(usize, f64, f64)]) -> Structure {
    let mut structure = Structure::from(members);
    let all = joints(&structure, site).unwrap();
    structure.joints = (all.iter())
        .filter(|joint| matches!(joint.between, [_, PartId::Member(_)]))
        .map(|joint| JointSetting {
            between: joint.between,
            near: joint.near,
            joint: JointType::Separate,
        })
        .collect();
    for &(member, x, y) in places {
        let before = structure.trims.len();
        structure.trims = toggle_trim(&structure, site, member, Point { x, y }).unwrap();
        assert_eq!(structure.trims.len(), before + 1);
    }
    structure
}

fn node_at(analysis: &Analysis, member: usize, x: f64, y: f64) -> usize {
    let mesh = analysis.mesh();
    let distance = |&node: &usize| (mesh.nodes[node][0] - x).hypot(mesh.nodes[node][1] - y);
    let nearest = (mesh.members[member].clone())
        .min_by(|a, b| distance(a).total_cmp(&distance(b)))
        .expect("the member has nodes");
    assert!(distance(&nearest) < 1e-6, "no node at {x}, {y}");
    nearest
}

/// The area of timber that weighs as much as all members do.
fn area(analysis: &Analysis) -> f64 {
    let weights = analysis.under_own_weight().weights;
    let newtons: f64 = weights.iter().map(|weight| weight.newtons[1]).sum();
    -newtons / (MaterialId::Timber.properties().density * GRAVITY * WIDTH)
}

fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = (actual / expected - 1.0).abs();
    assert!(error < tolerance, "{actual} is not {expected}: {error}");
}

/// How far the tip of a level cantilever sinks, bending and shear together.
fn drop_of_tip(length: f64, depth: f64) -> f64 {
    let timber = MaterialId::Timber.properties();
    let load = timber.density * GRAVITY * depth;
    let stiffness = timber.youngs_modulus * depth.powi(3) / 12.0;
    let shear = timber.youngs_modulus / (2.0 * (1.0 + timber.poisson_ratio)) * depth * 5.0 / 6.0;
    load * length.powi(4) / (8.0 * stiffness) + load * length.powi(2) / (2.0 * shear)
}

#[test]
fn a_beam_trimmed_at_a_post_bends_as_if_it_ended_there() {
    let site = Site {
        anchors: vec![block(-30.0, -20.0, 0.0, 3.0), block(-2.0, 4.0, -7.0, 2.0)],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-26.0, 0.0), (9.0, 0.0)]);
    // Off the lines between elements.
    for left in [0.0, 0.13, 0.31] {
        let post = straight(1.1, &[(left + 0.55, -7.0), (left + 0.55, 5.0)]);
        let members = vec![beam.clone(), post];
        let structure = trimmed(members, &site, &[(0, left + 0.5, 0.0), (0, 6.0, 0.0)]);
        let shorter = straight(1.0, &[(-26.0, 0.0), (left, 0.0)]);
        let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
        let drawn = Analysis::new(&Structure::from(vec![shorter]), &site, WIDTH).unwrap();
        let tip = |analysis: &Analysis| {
            -analysis.under_own_weight().displacements[node_at(analysis, 0, left, 0.0)][1]
        };
        assert_within(tip(&analysis), tip(&drawn), 0.01);
        // The bolts in the bank give a little, as if it were longer.
        assert_within(tip(&analysis), drop_of_tip(20.0 + left, 1.0), 0.12);
        assert_within(area(&analysis), 26.0 + left + 12.0 * 1.1, 1e-3);
    }
}

#[test]
fn a_beam_trimmed_along_its_length_is_as_deep_as_what_is_left() {
    let site = Site {
        anchors: vec![block(-30.0, -20.0, 0.0, 6.0)],
        ..Site::default()
    };
    // A slender one covers the upper half of a deep one, from inside the bank to the tip.
    let deep = Member {
        road: true,
        ..straight(2.0, &[(-26.0, 0.0), (0.0, 0.0)])
    };
    let cover = straight(1.0, &[(-22.0, 0.5), (0.0, 0.5)]);
    let structure = trimmed(vec![deep, cover], &site, &[(0, -5.0, 0.5)]);
    let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
    let mesh = analysis.mesh();
    // The road lies on what is now the top.
    let on_road = |x: f64, y: f64| {
        (mesh.road.iter().flatten()).any(|&node| {
            (mesh.nodes[node][0] - x).abs() < 0.6 && (mesh.nodes[node][1] - y).abs() < 1e-6
        })
    };
    assert!(on_road(-7.0, 0.0) && !on_road(-7.0, 1.0));
    let tip = -analysis.under_own_weight().displacements[node_at(&analysis, 0, 0.0, 0.0)][1];
    // The bolts in the bank give a little. With the road, which weighs as much as more timber would.
    let surface = ROAD_MASS / MaterialId::Timber.properties().density;
    assert_within(tip, drop_of_tip(20.0, 1.0) * (1.0 + surface), 0.08);
}

#[test]
fn what_is_trimmed_away_entirely_is_not_there() {
    let site = Site {
        anchors: vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-13.0, 0.0), (13.0, 0.0)]);
    let post = straight(1.0, &[(0.0, -4.0), (0.0, 4.0)]);
    let alone = Analysis::new(&Structure::from(vec![beam.clone()]), &site, WIDTH).unwrap();
    let places = |post| [-2.0, 0.0, 2.0].map(|y| (post, 0.0, y));
    // Before and after another one.
    for (members, places) in [
        (vec![beam.clone(), post.clone()], places(1)),
        (vec![post, beam], places(0)),
    ] {
        let structure = trimmed(members, &site, &places);
        let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
        assert_within(area(&analysis), area(&alone), 1e-9);
        assert_within(analysis.sag(), alone.sag(), 1e-9);
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        assert_eq!(run.record(3, &mut OwnWeightOnly).frames.len(), 4);
    }
}

#[test]
fn what_is_left_of_a_circle_lies_in_a_notch_and_not_in_a_hole() {
    let site = Site {
        anchors: vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-13.0, 0.0), (13.0, 0.0)]);
    let circle = member(CurveType::Circle, 0.6, &[(3.0, 0.4)]);
    let mut structure = Structure::from(vec![beam, circle]);
    // What sticks out above the beam.
    let at = Point { x: 3.0, y: 0.6 };
    structure.trims = toggle_trim(&structure, &site, 1, at).unwrap();
    assert_eq!(structure.trims.len(), 1);
    let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
    // It fills the notch that it lies in.
    assert_within(area(&analysis), 26.0, 0.002);
}

#[test]
fn what_lies_in_the_bank_beyond_a_trimmed_part_keeps_its_shape() {
    let site = Site {
        anchors: vec![block(-6.0, 0.0, -1.0, 2.0), block(12.0, 18.0, -1.0, 2.0)],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-3.0, 0.0), (15.0, 0.0)]);
    let post = straight(1.0, &[(6.0, 3.0), (6.0, -2.0)]);
    let mut structure = Structure::from(vec![beam, post]);
    let at = Point { x: 9.0, y: 0.1 };
    structure.trims = toggle_trim(&structure, &site, 0, at).unwrap();
    let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
    // The beam up to the post and its lower half in the far bank, and the post above and below it.
    assert_within(area(&analysis), 9.5 + 1.5 + 4.0, 1e-3);
}

#[test]
fn a_short_piece_beyond_a_trimmed_part_outlasts_a_cut_elsewhere() {
    let site = Site {
        anchors: vec![
            block(-6.0, 0.0, -1.0, 2.0),
            block(12.0, 18.0, -1.0, 2.0),
            block(2.0, 10.0, -6.0, 2.0),
        ],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-3.0, 0.0), (9.2, 0.0)]);
    let post = |x: f64, width: f64| straight(width, &[(x, 3.0), (x, -6.0)]);
    let mut structure = Structure::from(vec![beam, post(4.0, 1.0), post(9.0, 0.6)]);
    let at = Point { x: 6.0, y: 0.0 };
    structure.trims = toggle_trim(&structure, &site, 0, at).unwrap();
    let post = PartId::Member(1);
    structure.joints = vec![JointSetting {
        between: [PartId::Member(0), post],
        near: Point { x: 4.0, y: 0.0 },
        joint: JointType::Glued { kept: Some(post) },
    }];
    let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
    let mesh = analysis.mesh();
    assert!((mesh.members[0].clone()).any(|node| mesh.nodes[node][0] > 8.0));
}

#[test]
fn an_arch_without_the_corners_below_a_beam_still_holds_it() {
    let site = Site {
        anchors: vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)],
        ..Site::default()
    };
    let beam = straight(1.0, &[(-13.0, 0.0), (13.0, 0.0)]);
    let arch = member(
        CurveType::Smooth,
        1.0,
        &[(-8.0, -0.6), (0.0, 4.0), (8.0, -0.6)],
    );
    let whole = Structure::from(vec![beam.clone(), arch]);
    let mut structure = whole.clone();
    for x in [-7.8, 7.8] {
        let at = Point { x, y: -0.7 };
        structure.trims = toggle_trim(&structure, &site, 1, at).unwrap();
    }
    assert_eq!(structure.trims.len(), 2);
    let sag = |structure: &Structure| Analysis::new(structure, &site, WIDTH).unwrap().sag();
    // The corners carry little.
    assert_within(sag(&structure), sag(&whole), 0.05);
    let alone = sag(&Structure::from(vec![beam]));
    assert!((sag(&structure) / alone - 1.0).abs() > 0.1, "{alone}");
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    assert_eq!(run.record(3, &mut OwnWeightOnly).frames.len(), 4);
}
