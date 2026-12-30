//! Designs with cables as a player would draw them, checked and tested.

use bh_model::{
    Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Point, Site, Station,
    Structure, TestLoad,
};
use bh_sim::{Analysis, AnalysisMesh, AnalysisResult, OwnWeightOnly, SimError, TestRun};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;

fn member(material: MaterialId, curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
    Member {
        road: false,
        material,
        curve,
        stations: (points.iter())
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

fn cable(from: (f64, f64), to: (f64, f64), height: f64) -> Member {
    straight(
        MaterialId::Cable,
        &[(from.0, from.1, height), (to.0, to.1, height)],
    )
}

fn block(from: f64, to: f64, y: f64, height: f64) -> Anchor {
    Anchor {
        body: straight(MaterialId::Steel, &[(from, y, height), (to, y, height)]),
    }
}

fn site(anchors: Vec<Anchor>) -> Site {
    Site { anchors }
}

fn load(x: f64, y: f64, mass: f64) -> TestLoad {
    TestLoad {
        position: Point { x, y },
        mass,
    }
}

fn banks() -> Site {
    site(vec![
        block(-14.0, -10.0, -1.0, 2.0),
        block(10.0, 14.0, -1.0, 2.0),
    ])
}

fn deck(height: f64) -> Member {
    straight(
        MaterialId::Steel,
        &[(-12.0, 0.0, height), (12.0, 0.0, height)],
    )
}

/// What a member weighs, in newtons.
fn weight(member: &Member) -> f64 {
    member.area().unwrap() * WIDTH * member.material.properties().density * GRAVITY
}

/// The mean pull along a cable near a point, in newtons.
fn pull(
    mesh: &AnalysisMesh,
    result: &AnalysisResult,
    member: usize,
    at: (f64, f64),
    height: f64,
) -> f64 {
    let near = |n: &usize| (mesh.nodes[*n][0] - at.0).hypot(mesh.nodes[*n][1] - at.1) < 0.5;
    let nodes: Vec<usize> = mesh.members[member].clone().filter(near).collect();
    assert!(!nodes.is_empty());
    let sum: f64 = nodes.iter().map(|&n| result.stress[n].signed()).sum();
    let stress = sum / nodes.len() as f64 * MaterialId::Cable.properties().tensile_strength;
    stress * height * WIDTH
}

fn furthest(result: &AnalysisResult) -> f64 {
    (result.displacements.iter())
        .map(|[x, y]| x.hypot(*y))
        .fold(0.0, f64::max)
}

#[track_caller]
fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = (actual / expected - 1.0).abs();
    assert!(error < tolerance, "{actual} != {expected}, off by {error}");
}

/// A deck that hangs from the ground above on two cables.
fn hung(deck: Member, height: f64) -> (Structure, Site) {
    let cables = [-10.0, 10.0].map(|x| cable((x, 0.0), (x, 10.0), height));
    let above = [-10.0, 10.0].map(|x| block(x - 2.0, x + 2.0, 10.0, 2.0));
    let [left, right] = cables;
    (Structure::from(vec![deck, left, right]), site(above.into()))
}

#[test]
fn cables_carry_the_deck_that_hangs_from_them() {
    let (structure, site) = hung(deck(0.5), 0.05);
    // The parts of the cables above the middle of the deck, down to halfway, hang from there too.
    let half = weight(&structure.members[0]) / 2.0 + weight(&structure.members[1]) / 2.0;
    let analysis = Analysis::new(&structure, &site, WIDTH).unwrap();
    let mesh = analysis.mesh();
    let check = |result: &AnalysisResult| {
        for (member, x) in [(1, -10.0), (2, 10.0)] {
            assert_within(pull(&mesh, result, member, (x, 5.0), 0.05), half, 0.02);
        }
        // The ground holds everything, cables included.
        let held: f64 = result.ground.iter().map(|force| force.newtons[1]).sum();
        assert_within(held, structure.members.iter().map(weight).sum(), 0.01);
    };
    let still = analysis.under_own_weight();
    check(&still);
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    let recording = run.record(30, &mut OwnWeightOnly);
    let last = &recording.frames.last().unwrap().result;
    check(last);
    assert_within(furthest(last), furthest(&still), 0.02);
}

#[test]
fn a_cable_that_is_overloaded_snaps() {
    // The thin middle holds 1000 MPa, and gets about 1400 or 700. The ends are thick enough for
    // the joints to hold.
    for (height, snaps) in [(0.001, true), (0.002, false)] {
        let (mut structure, site) = hung(deck(1.5), 0.05);
        for cable in &mut structure.members[1..] {
            let x = cable.stations[0].position.x;
            let thin = [
                (x, 0.0, 0.05),
                (x, 2.0, height),
                (x, 8.0, height),
                (x, 10.0, 0.05),
            ];
            *cable = straight(MaterialId::Cable, &thin);
        }
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let recording = run.record(21, &mut OwnWeightOnly);
        assert!(!run.is_stuck());
        assert_eq!(recording.meshes.len() > 1, snaps, "{height}");
        let fallen = furthest(&recording.frames.last().unwrap().result);
        assert_eq!(fallen > 0.2, snaps, "{fallen}");
    }
}

#[test]
fn cables_do_not_prop_up_a_beam() {
    let beam = straight(MaterialId::Steel, &[(0.0, 5.0, 0.5), (8.0, 5.0, 0.5)]);
    let props = [2.0, 6.0].map(|x| cable((x, 0.0), (x, 5.0), 0.1));
    let [left, right] = props;
    let structure = Structure::from(vec![beam, left, right]);
    let site = site(vec![block(-2.0, 10.0, -1.0, 2.2)]);
    let error = Analysis::new(&structure, &site, WIDTH).err();
    assert!(matches!(error, Some(SimError::NotHeld { .. })), "{error:?}");
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    // A straight one takes a moment to bend aside.
    let recording = run.record(120, &mut OwnWeightOnly);
    assert!(!run.is_stuck());
    assert!(furthest(&recording.frames.last().unwrap().result) > 2.0);
}

/// A deck too thin to span the gap well, on hangers from a curved cable between two masts.
fn suspension() -> Structure {
    const HALF: f64 = 10.5;
    let mast = |x: f64| straight(MaterialId::Steel, &[(x, -0.5, 0.6), (x, 9.0, 0.6)]);
    let main = [(-HALF, 8.5, 0.1), (0.0, 2.0, 0.1), (HALF, 8.5, 0.1)];
    // The main cable is a part of a circle.
    let radius = (HALF * HALF + 6.5 * 6.5) / 13.0;
    let height = |x: f64| 2.0 + radius - (radius * radius - x * x).sqrt();
    let mut members = vec![
        deck(0.2),
        mast(-HALF),
        mast(HALF),
        member(MaterialId::Cable, CurveType::Smooth, &main),
        cable((-HALF, 8.5), (-13.5, -0.5), 0.1),
        cable((HALF, 8.5), (13.5, -0.5), 0.1),
    ];
    members.extend([-6.0, -3.0, 0.0, 3.0, 6.0].map(|x| cable((x, 0.0), (x, height(x)), 0.05)));
    Structure::from(members)
}

#[test]
fn a_suspension_bridge_stands() {
    let analysis = Analysis::new(&suspension(), &banks(), WIDTH).unwrap();
    let mesh = analysis.mesh();
    let of_deck = |result: &AnalysisResult| {
        let moved = &result.displacements[mesh.members[0].clone()];
        moved.iter().map(|[_, y]| -y).fold(0.0, f64::max)
    };
    let mut run = TestRun::new(&suspension(), &banks(), WIDTH).unwrap();
    let recording = run.record(60, &mut OwnWeightOnly);
    assert!(!run.is_stuck());
    assert_eq!(recording.meshes.len(), 1);
    let tested = of_deck(&recording.frames.last().unwrap().result);
    let checked = of_deck(&analysis.under_own_weight());
    assert_within(checked, tested, 0.1);
    let loaded = analysis.under(&[load(-3.0, 1.0, 30e3)]).unwrap().result;
    // It stands under the load too, and not far from where it was.
    assert!(of_deck(&loaded) < 2.0 * checked);
}

#[test]
fn a_cable_can_hang_from_a_circle_through_its_end() {
    let (mut structure, above) = hung(deck(0.5), 0.3);
    for (cable, x) in [(1, -10.0), (2, 10.0)] {
        let pin = [(x, 0.0, 0.1)];
        (structure.members).push(member(MaterialId::Steel, CurveType::Circle, &pin));
        // Only the circle holds them together. The cable goes on below it.
        structure.members[cable].stations[0].position.y = -0.2;
        structure.joints.push(JointSetting {
            between: [PartId::Member(0), PartId::Member(cable)],
            near: Point { x, y: 0.0 },
            joint: JointType::Separate,
        });
    }
    let half = weight(&structure.members[0]) / 2.0 + weight(&structure.members[1]) / 2.0;
    let analysis = Analysis::new(&structure, &above, WIDTH).unwrap();
    let still = analysis.under_own_weight();
    let up = (-10.0, 5.0);
    assert_within(pull(&analysis.mesh(), &still, 1, up, 0.3), half, 0.03);
    let mut run = TestRun::new(&structure, &above, WIDTH).unwrap();
    let recording = run.record(30, &mut OwnWeightOnly);
    assert!(!run.is_stuck());
    let last = &recording.frames.last().unwrap().result;
    assert_within(pull(&analysis.mesh(), last, 1, up, 0.3), half, 0.05);
}
