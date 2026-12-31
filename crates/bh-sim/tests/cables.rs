//! Designs with cables as a player would draw them, checked and tested.

use bh_model::{
    Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Placement, Point, Site,
    Station, Structure, TestLoad, toggle_trim,
};
use bh_sim::{Analysis, AnalysisMesh, AnalysisResult, OwnWeightOnly, SimError, TestRun};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;
const PLACEMENTS: [Placement; 3] = [Placement::Centred, Placement::Left, Placement::Right];

fn member(material: MaterialId, curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
    Member {
        road: false,
        placement: Placement::default(),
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
        goes_on: None,
    }
}

fn site(anchors: Vec<Anchor>) -> Site {
    Site {
        anchors,
        ..Site::default()
    }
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
fn a_cable_pulls_as_well_on_either_side_of_its_line() {
    let (structure, site) = hung(deck(0.5), 0.05);
    let half = weight(&structure.members[0]) / 2.0 + weight(&structure.members[1]) / 2.0;
    for placement in [Placement::Left, Placement::Right] {
        let mut placed = structure.clone();
        for cable in &mut placed.members[1..] {
            cable.placement = placement;
        }
        let analysis = Analysis::new(&placed, &site, WIDTH).unwrap();
        let (mesh, still) = (analysis.mesh(), analysis.under_own_weight());
        let mut run = TestRun::new(&placed, &site, WIDTH).unwrap();
        let recording = run.record(30, &mut OwnWeightOnly);
        for result in [&still, &recording.frames.last().unwrap().result] {
            for (member, x) in [(1, -10.0), (2, 10.0)] {
                assert_within(pull(&mesh, result, member, (x, 5.0), 0.05), half, 0.02);
            }
        }
    }
}

#[test]
fn a_cable_that_is_overloaded_snaps() {
    // The thin middle holds 1000 MPa, and gets about 1400 or 700. The ends are thick enough for
    // the joints to hold.
    for (height, snaps) in [(0.0005, true), (0.001, false)] {
        let (mut structure, site) = hung(deck(0.75), 0.05);
        for cable in &mut structure.members[1..] {
            let x = cable.stations[0].position.x;
            let thin = [
                (x, 0.0, 0.05),
                (x, 2.0, 0.05),
                (x, 4.0, height),
                (x, 6.0, height),
                (x, 8.0, 0.05),
                (x, 10.0, 0.05),
            ];
            *cable = straight(MaterialId::Cable, &thin);
        }
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let recording = run.record(45, &mut OwnWeightOnly);
        assert!(!run.is_stuck());
        assert_eq!(recording.meshes.len() > 1, snaps, "{height}");
        let fallen = furthest(&recording.frames.last().unwrap().result);
        assert_eq!(fallen > 0.2, snaps, "{fallen}");
    }
}

/// A beam at y = 0 on two cables that stand on the ground, for each thickness and length.
fn propped(thick: f64, long: f64) -> (Structure, Site) {
    let beam = straight(MaterialId::Steel, &[(-4.0, 0.0, 0.5), (4.0, 0.0, 0.5)]);
    let [left, right] = [-3.0, 3.0].map(|x| cable((x, 0.0), (x, -long), thick));
    let ground = block(-6.0, 6.0, -long - 0.9, 2.0);
    (Structure::from(vec![beam, left, right]), site(vec![ground]))
}

#[test]
fn cables_do_not_prop_up_a_beam() {
    // Slender ones bend aside, and thick ones crumple.
    for (thick, long) in [(0.05, 5.0), (0.1, 5.0), (0.1, 2.0), (0.2, 5.0)] {
        let (structure, site) = propped(thick, long);
        let error = Analysis::new(&structure, &site, WIDTH).err();
        assert!(
            matches!(error, Some(SimError::NotHeld { .. })),
            "{thick} {long}: {error:?}"
        );
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let recording = run.record(75, &mut OwnWeightOnly);
        assert!(!run.is_stuck());
        let sunk = furthest(&recording.frames.last().unwrap().result);
        assert!(sunk > 0.15 * long, "{thick} {long}: {sunk}");
    }
}

#[test]
fn cables_below_a_deck_do_not_hold_it_up() {
    let sag = |props: &[f64]| {
        let mut structure = Structure::from(vec![deck(0.3)]);
        (structure.members).extend(props.iter().map(|&x| cable((x, 0.0), (x, -4.0), 0.02)));
        let mut site = banks();
        site.anchors.push(block(-9.0, 9.0, -4.9, 2.0));
        let checked = furthest(
            &Analysis::new(&structure, &site, WIDTH)
                .unwrap()
                .under_own_weight(),
        );
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let recording = run.record(30, &mut OwnWeightOnly);
        assert!(!run.is_stuck());
        let last = &recording.frames.last().unwrap().result;
        // The cables themselves bend further aside.
        let of_deck = (last.displacements[..200].iter()).map(|[_, y]| -y);
        [checked, of_deck.fold(0.0, f64::max)]
    };
    let [checked, tested] = sag(&[]);
    let [with_checked, with_tested] = sag(&[-5.0, 0.0, 5.0]);
    // They weigh a little, half of which hangs from the deck.
    assert_within(with_checked, checked, 0.1);
    assert_within(with_tested, tested, 0.1);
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
    // The still picture leaves out how the cables line up with their pull as they move.
    assert_within(checked, tested, 0.15);
    let loaded = analysis.under(&[load(-3.0, 1.0, 30e3)]).unwrap().result;
    // It stands under the load too, and not far from where it was.
    assert!(of_deck(&loaded) < 2.0 * checked);
    // Far more makes some of the cables slack, and the rest still hold it.
    assert!(analysis.under(&[load(-3.0, 1.0, 100e3)]).is_ok());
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

/// The stiffer one, which is the steel here, keeps its space.
const GLUED: JointType = JointType::Glued { kept: None };

/// Steel beams of 6 m, one below the other, on two cables that hang from the ground at y = 10. Each
/// beam is joined to the cables as given.
fn chandelier(beams: &[(f64, JointType)], end: f64, thick: f64) -> (Structure, Site) {
    // The beams come first, so that cutting the cables renumbers what comes after.
    let mut structure = Structure::from(
        (beams.iter())
            .map(|&(y, _)| straight(MaterialId::Steel, &[(-3.0, y, 0.4), (3.0, y, 0.4)]))
            .collect::<Vec<_>>(),
    );
    for x in [-2.0, 2.0] {
        for (beam, &(y, joint)) in beams.iter().enumerate() {
            structure.joints.push(JointSetting {
                between: [
                    PartId::Member(beam),
                    PartId::Member(structure.members.len()),
                ],
                near: Point { x, y },
                joint,
            });
        }
        structure.members.push(cable((x, 10.0), (x, end), thick));
    }
    let above = [-2.0, 2.0].map(|x| block(x - 1.0, x + 1.0, 10.0, 1.0));
    (structure, site(above.into()))
}

#[test]
fn a_cable_can_be_glued_anywhere_along_it() {
    for thick in [0.02, 0.03, 0.08, 0.2] {
        for i in 0..20 {
            let y = 0.05 * f64::from(i);
            let (structure, site) = chandelier(&[(y, GLUED)], y, thick);
            let analysis = Analysis::new(&structure, &site, WIDTH);
            let still = analysis
                .as_ref()
                .unwrap_or_else(|e| panic!("{thick} {y}: {e:?}"))
                .under_own_weight();
            // Half of the beam, and the lower half of the cable.
            let half = (weight(&structure.members[0]) + weight(&structure.members[1])) / 2.0;
            let mesh = analysis.as_ref().unwrap().mesh();
            let pull = pull(&mesh, &still, 1, (-2.0, 5.0), thick);
            // A thick one bends at its ends, and its mean stress near a point is not quite free of that.
            assert_within(pull, half, if thick > 0.1 { 0.07 } else { 0.04 });
        }
    }
}

#[test]
fn a_cable_can_be_glued_at_any_angle() {
    let beam = straight(MaterialId::Steel, &[(-3.0, 0.0, 0.4), (3.0, 0.0, 0.4)]);
    for (degrees, thick, high) in [30.0_f64, 45.0, 60.0, 75.0]
        .into_iter()
        .flat_map(|degrees| {
            [(0.02, 7.0), (0.03, 6.0), (0.05, 6.0), (0.1, 9.0)].map(|(t, h)| (degrees, t, h))
        })
    {
        let out = 2.0 + high / degrees.to_radians().tan();
        let mut structure = Structure::from(vec![beam.clone()]);
        for (cable_index, side) in [(1, -1.0), (2, 1.0)] {
            (structure.members).push(cable((side * 2.0, 0.0), (side * out, high), thick));
            structure.joints.push(JointSetting {
                between: [PartId::Member(0), PartId::Member(cable_index)],
                near: Point {
                    x: side * 2.0,
                    y: 0.0,
                },
                joint: GLUED,
            });
        }
        let above = [-out, out].map(|x| block(x - 1.0, x + 1.0, high, 1.0));
        let analysis = Analysis::new(&structure, &site(above.into()), WIDTH);
        let analysis = analysis.unwrap_or_else(|e| panic!("{degrees} {thick} {high}: {e:?}"));
        // Half of the beam and of the cable, as the upright part of the pull.
        let half = (weight(&beam) + weight(&structure.members[1])) / 2.0;
        let middle = (-f64::midpoint(2.0, out), high / 2.0);
        let still = analysis.under_own_weight();
        let pull = pull(&analysis.mesh(), &still, 1, middle, thick);
        assert_within(pull * degrees.to_radians().sin(), half, 0.05);
    }
}

#[test]
fn a_short_piece_of_cable_below_a_glued_joint_holds() {
    for thick in [0.05, 0.1] {
        for below in [0.8, 1.0, 1.5, 1.9, 2.5] {
            let (structure, site) = chandelier(&[(0.0, GLUED), (-below, GLUED)], -below, thick);
            let analysis = Analysis::new(&structure, &site, WIDTH);
            assert!(analysis.is_ok(), "{thick} {below}: {:?}", analysis.err());
        }
    }
}

#[test]
fn a_beam_that_slides_through_cables_cuts_them() {
    for thick in [0.05, 0.1, 0.15, 0.2, 0.3] {
        let (structure, site) = chandelier(&[(0.0, JointType::Slide { kept: None })], -1.0, thick);
        let analysis = Analysis::new(&structure, &site, WIDTH);
        assert!(matches!(analysis.err(), Some(SimError::NotHeld { .. })));
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let recording = run.record(45, &mut OwnWeightOnly);
        let fallen = furthest(&recording.frames.last().unwrap().result);
        assert!(fallen > 3.0, "{thick}: {fallen}");
    }
}

#[test]
fn a_slack_cross_with_a_pin_in_the_middle_does_no_harm() {
    let mut structure = Structure::from(vec![deck(0.3)]);
    let mut site = banks();
    site.anchors.push(block(-9.0, 9.0, -4.9, 2.0));
    let sag = |structure: &Structure| {
        let analysis = Analysis::new(structure, &site, WIDTH).unwrap();
        furthest(&analysis.under_own_weight())
    };
    let alone = sag(&structure);
    structure.members.extend([
        cable((-3.0, 0.0), (3.0, -4.0), 0.3),
        cable((3.0, 0.0), (-3.0, -4.0), 0.3),
        member(MaterialId::Steel, CurveType::Circle, &[(0.0, -2.0, 0.1)]),
    ]);
    // Half of their weight hangs from the deck.
    assert!(sag(&structure) < 2.0 * alone);
}

#[test]
fn joints_hold_on_cables_whose_ends_are_trimmed() {
    PLACEMENTS
        .into_iter()
        .for_each(joints_hold_on_trimmed_cables);
}

fn joints_hold_on_trimmed_cables(placement: Placement) {
    let beam = straight(MaterialId::Steel, &[(-3.0, 0.0, 0.4), (3.0, 0.0, 0.4)]);
    let sides = [(1, -1.0), (2, 1.0)];
    // How far the cables lean out, how thick they are and how far they go on below the deck. The
    // third row is at exactly 45°.
    for (out, thick, below) in [
        (0.0, 0.05, 0.5),
        (3.0, 0.02, 1.0),
        (8.0, 0.05, 0.5),
        (8.0, 0.08, 1.0),
    ] {
        for joint in [GLUED, JointType::Bolted] {
            let at = |side: f64, y: f64| (side * (2.0 + out * y / 8.0), y);
            let mut structure = Structure::from(vec![beam.clone()]);
            for (index, side) in sides {
                let cable = cable(at(side, -below), at(side, 8.0), thick);
                structure.members.push(Member { placement, ..cable });
                structure.joints.push(JointSetting {
                    between: [PartId::Member(0), PartId::Member(index)],
                    near: Point {
                        x: side * 2.0,
                        y: 0.0,
                    },
                    joint,
                });
            }
            let above = [-2.0 - out, 2.0 + out].map(|x| block(x - 1.0, x + 1.0, 8.0, 1.0));
            let site = site(above.into());
            for (index, _) in sides {
                // In the middle of its material, near the lower end.
                let axis = structure.members[index].axis().unwrap();
                let [foot, top] = [axis[0], axis[axis.len() - 1]].map(|s| s.position);
                let at = foot + (top - foot) * (0.1 * below / (8.0 + below));
                structure.trims = toggle_trim(&structure, &site, index, at).unwrap();
            }
            assert_eq!(structure.trims.len(), 2);
            let analysis = Analysis::new(&structure, &site, WIDTH);
            assert!(
                analysis.is_ok(),
                "{placement:?} {out} {thick} {:?}",
                analysis.err()
            );
        }
    }
}

#[test]
fn a_curved_cable_can_be_glued() {
    PLACEMENTS.into_iter().for_each(glue_a_curved_cable);
}

fn glue_a_curved_cable(placement: Placement) {
    for (out, thick) in [(1.5, 0.03), (3.5, 0.05), (3.5, 0.08), (10.0, 0.05)] {
        let beam = straight(MaterialId::Steel, &[(-3.0, 0.0, 0.4), (3.0, 0.0, 0.4)]);
        let mut structure = Structure::from(vec![beam]);
        for (index, side) in [(1, -1.0), (2, 1.0)] {
            let at = |along: f64, up: f64| (side * (2.0 + along * out), 6.0 * up, thick);
            let points = [at(0.0, 0.0), at(0.55, 0.42), at(1.0, 1.0)];
            let cable = member(MaterialId::Cable, CurveType::Smooth, &points);
            structure.members.push(Member { placement, ..cable });
            structure.joints.push(JointSetting {
                between: [PartId::Member(0), PartId::Member(index)],
                near: Point {
                    x: side * 2.0,
                    y: 0.0,
                },
                joint: GLUED,
            });
        }
        let above = [-2.0 - out, 2.0 + out].map(|x| block(x - 1.0, x + 1.0, 6.0, 1.0));
        let analysis = Analysis::new(&structure, &site(above.into()), WIDTH);
        assert!(analysis.is_ok(), "{out} {thick} {:?}", analysis.err());
    }
}

#[test]
fn a_level_cable_hardly_sags_however_it_is_held_by_its_banks() {
    // Its weight counts where it is held, because it pulls itself nearly straight.
    for joint in [JointType::Bolted, JointType::Glued { kept: None }] {
        for height in [0.05, 0.1, 0.2] {
            let mut design = Structure::from(vec![cable((-12.0, -1.0), (12.0, -1.0), height)]);
            design.joints = [-11.0, 11.0]
                .into_iter()
                .enumerate()
                .map(|(bank, x)| JointSetting {
                    between: [PartId::Member(0), PartId::Anchor(bank)],
                    near: Point { x, y: -1.0 },
                    joint,
                })
                .collect();
            let analysis = Analysis::new(&design, &banks(), WIDTH).unwrap();
            assert!(
                analysis.sag() < 0.02,
                "{joint:?} {height}: {}",
                analysis.sag()
            );
            for bond in &analysis.under_own_weight().bonds {
                assert!(bond.used < 0.5, "{joint:?} {height}: {}", bond.used);
            }
        }
    }
}
