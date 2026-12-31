//! Tests of designs as a player would draw them, from the first moment to the last piece falling.

use bh_fea::{MaterialPoint, Motion, Vec2};
use bh_model::{
    Anchor, CurveType, Design, JointSetting, JointType, Judge, MaterialId, Member, Moment, PartId,
    PassRule, Placement, Point, Site, Station, Structure, Verdict,
};
use bh_sim::{
    Analysis, AnalysisMesh, FRAMES_PER_SECOND, Force, LoadCase, OwnWeightOnly, Recording, SimError,
    TestRun,
};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;

fn straight(material: MaterialId, points: &[(f64, f64, f64)]) -> Member {
    Member {
        road: false,
        placement: Placement::default(),
        material,
        curve: CurveType::Straight,
        stations: points
            .iter()
            .map(|&(x, y, height)| Station {
                position: Point { x, y },
                height,
            })
            .collect(),
    }
}

fn block(from: f64, to: f64, y: f64, height: f64) -> Anchor {
    Anchor {
        body: straight(MaterialId::Steel, &[(from, y, height), (to, y, height)]),
        goes_on: None,
    }
}

/// Two banks with a 20 m gap between them.
fn banks() -> Site {
    Site {
        anchors: vec![block(-16.0, -10.0, 0.0, 3.0), block(10.0, 16.0, 0.0, 3.0)],
        ..Site::default()
    }
}

fn beam(material: MaterialId) -> Member {
    straight(material, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)])
}

fn start(members: Vec<Member>, site: Site) -> TestRun {
    TestRun::new(&Structure::from(members), &site, WIDTH).unwrap()
}

/// Presses down where it was put, harder and harder, until that part falls.
struct Growing {
    at: MaterialPoint,
    newtons_per_second: f64,
}

impl Growing {
    /// On the first member, near a position.
    fn on(run: &TestRun, position: Vec2, newtons_per_second: f64) -> Self {
        let mesh = &run.structure().model().mesh;
        let at = (0..mesh.elements.len())
            .find_map(|element| {
                let local = mesh.locate(element, position)?;
                Some(MaterialPoint { element, local })
            })
            .unwrap();
        Self {
            at,
            newtons_per_second,
        }
    }
}

impl LoadCase for Growing {
    fn forces(&mut self, structure: &Motion, time: f64) -> Vec<Force> {
        if structure.velocity_at(self.at)[1] < -6.0 {
            self.newtons_per_second = 0.0;
        }
        let newtons = [0.0, -self.newtons_per_second * time];
        vec![Force {
            at: self.at,
            newtons,
        }]
    }
}

fn node_at(mesh: &AnalysisMesh, x: f64, y: f64) -> usize {
    mesh.nodes
        .iter()
        .position(|p| (p[0] - x).hypot(p[1] - y) < 1e-6)
        .expect("a node there")
}

/// Which members gained nodes on a new mesh.
fn broken_members(recording: &Recording, mesh: usize) -> Vec<usize> {
    let (old, new) = (&recording.meshes[mesh - 1], &recording.meshes[mesh]);
    let mut broken: Vec<usize> = (old.triangles.iter().zip(&new.triangles))
        .filter(|(a, b)| a != b)
        .map(|(a, _)| {
            // A copy keeps the position of a node as built, so any corner will do.
            let built = old.members.last().unwrap().end;
            a.iter()
                .find(|&&n| n < built)
                .and_then(|n| old.members.iter().position(|m| m.contains(n)))
                .unwrap()
        })
        .collect();
    broken.sort_unstable();
    broken.dedup();
    broken
}

/// What playback relies on.
fn assert_well_formed(recording: &Recording) {
    let mut last: Option<&bh_sim::Frame> = None;
    for frame in &recording.frames {
        let mesh = &recording.meshes[frame.mesh];
        assert_eq!(frame.result.stress.len(), mesh.nodes.len());
        assert_eq!(frame.result.displacements.len(), mesh.nodes.len());
        assert_eq!(frame.result.pilings.len(), mesh.pilings.nodes.len());
        let mut places = frame.result.ground.iter().flat_map(|g| g.at);
        assert!(places.all(f64::is_finite));
        if let Some(last) = last {
            let same = last.mesh == frame.mesh;
            assert!(!same || last.result.weights.len() == frame.result.weights.len());
            assert_eq!(last.result.ground.len(), frame.result.ground.len());
        }
        if let Some(last) = last.filter(|last| last.mesh != frame.mesh) {
            assert_eq!((frame.mesh, frame.time), (last.mesh + 1, last.time));
            // Nothing has moved yet: every corner of every triangle is where it was.
            let old = &recording.meshes[last.mesh];
            assert_eq!(old.pilings.anchors, mesh.pilings.anchors);
            for (a, b) in (old.pilings.triangles.iter()).zip(&mesh.pilings.triangles) {
                for (&a, &b) in a.iter().zip(b) {
                    assert_eq!(old.pilings.nodes[a], mesh.pilings.nodes[b]);
                    assert_eq!(last.result.pilings[a], frame.result.pilings[b]);
                }
            }
            assert_eq!(old.triangles.len(), mesh.triangles.len());
            assert_eq!(old.member_triangles, mesh.member_triangles);
            for (a, b) in old.triangles.iter().zip(&mesh.triangles) {
                for (&a, &b) in a.iter().zip(b) {
                    assert_eq!(old.nodes[a], mesh.nodes[b]);
                    assert_eq!(last.result.displacements[a], frame.result.displacements[b]);
                    assert_eq!(last.result.stress[a], frame.result.stress[b]);
                    assert_eq!(last.result.strain[a], frame.result.strain[b]);
                }
            }
        } else if let Some(last) = last {
            let step = frame.time - last.time;
            assert!((step - 1.0 / FRAMES_PER_SECOND as f64).abs() < 1e-9);
        }
        last = Some(frame);
    }
}

/// What anchor bolts hold on each square metre of a seat. Pa
const ANCHOR_BOLTS: f64 = 2e6;

#[test]
fn a_strong_bridge_stands_still_just_as_the_analysis_says() {
    let site = banks();
    let structure = Structure::from(vec![beam(MaterialId::Steel)]);
    let expected = Analysis::new(&structure, &site, WIDTH)
        .unwrap()
        .under_own_weight();
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    let recording = run.record(60, &mut OwnWeightOnly);
    assert_well_formed(&recording);
    assert_eq!((recording.meshes.len(), recording.frames.len()), (1, 61));
    let middle = node_at(&recording.meshes[0], 0.0, -0.5);
    for frame in &recording.frames {
        let (drop, stress) = (
            frame.result.displacements[middle][1],
            frame.result.stress[middle].signed(),
        );
        assert!((drop / expected.displacements[middle][1] - 1.0).abs() < 0.01);
        assert!((stress / expected.stress[middle].signed() - 1.0).abs() < 0.01);
        let strain = frame.result.strain[middle].longer;
        assert!((strain / expected.strain[middle].longer - 1.0).abs() < 0.01);
    }
    assert!(!run.is_stuck());
}

#[test]
fn a_growing_load_snaps_the_bridge_in_the_middle() {
    let mut run = start(vec![beam(MaterialId::Timber)], banks());
    let mut load = Growing::on(&run, [0.0, 0.5], 2.5e6);
    let recording = run.record(120, &mut load);
    assert_well_formed(&recording);
    assert!(recording.meshes.len() > 1);
    let first = recording.frames.iter().find(|f| f.mesh == 1).unwrap();
    // Built in at both ends: PL/8 at the banks and at midspan, over bd²/6.
    let strength = MaterialId::Timber.properties().tensile_strength;
    let expected = strength * WIDTH / 6.0 * 8.0 / 20.0 / 2.5e6;
    let ratio = first.time / expected;
    assert!(
        (0.75..1.1).contains(&ratio),
        "{} not {expected}",
        first.time
    );
    let last = recording.frames.last().unwrap();
    // The pieces weigh as much as the whole did, each around its own middle.
    let weighs = |frame: &bh_sim::Frame| -> f64 {
        (frame.result.weights.iter()).map(|w| w.newtons[1]).sum()
    };
    let start = &recording.frames[0];
    assert_eq!(start.result.weights.len(), 1);
    assert!((weighs(last) / weighs(start) - 1.0).abs() < 1e-9);
    let weights = &last.result.weights;
    assert!(weights.len() > 1);
    let half = (weights.iter()).find(|w| (w.newtons[1] / weighs(last) - 0.5).abs() < 0.01);
    assert!((half.unwrap().at[0].abs() - 6.5).abs() < 0.2, "{weights:?}");
    let balance: f64 = weights.iter().map(|w| w.at[0] * w.newtons[1]).sum();
    assert!((balance / weighs(last)).abs() < 1e-6);
    let middle = node_at(&recording.meshes[0], 0.0, -0.5);
    // It snapped in the middle and the load fell through. Each half now stands out from its
    // bank alone, and droops by wL⁴/8EI. The bolts there have begun to give.
    let timber = MaterialId::Timber.properties();
    let droop = timber.density * GRAVITY * 10f64.powi(4) / (8.0 * timber.youngs_modulus / 12.0);
    let drop = -last.result.displacements[middle][1];
    assert!((drop / droop - 1.0).abs() < 0.25, "{drop} not {droop}");
}

#[test]
fn a_steel_bridge_sags_before_it_breaks_and_stays_bent() {
    /// Grows for two seconds, then goes away over half a second.
    struct ThereAndBack {
        at: MaterialPoint,
        most: f64,
    }
    impl LoadCase for ThereAndBack {
        fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
            let share = (time / 2.0).min((2.5 - time) / 0.5).max(0.0);
            vec![Force {
                at: self.at,
                newtons: [0.0, -share * self.most],
            }]
        }
    }
    // Built in at both ends, it only starts to sag freely once it has given way at both banks and
    // at midspan: at 8/L times the moment σbh²/4 that a wholly yielded section carries.
    let strength = MaterialId::Steel.properties().tensile_strength;
    let collapse = 8.0 / 20.0 * strength * WIDTH / 4.0;
    // How far the middle drops at the most, and what is left of that at the end.
    let drops = |share: f64| {
        let mut run = start(vec![beam(MaterialId::Steel)], banks());
        let at = Growing::on(&run, [0.0, 0.5], 0.0).at;
        let most = share * collapse;
        let recording = run.record(120, &mut ThereAndBack { at, most });
        assert_eq!(recording.meshes.len(), 1, "it broke");
        assert_well_formed(&recording);
        let middle = node_at(&recording.meshes[0], 0.0, -0.5);
        let end = &recording.frames[120].result;
        let elastic = strength / MaterialId::Steel.properties().youngs_modulus;
        // What has given way stays stretched, though little stress is left.
        let stayed = end.strain[middle].longer > 2.0 * elastic;
        assert_eq!(stayed, share > 1.0, "{:?}", end.strain[middle]);
        assert!(end.stress[middle].worst() < 1.0);
        let drop = |frame: usize| -recording.frames[frame].result.displacements[middle][1];
        ((0..=120).map(drop).fold(0.0, f64::max), drop(120))
    };
    let (within, left) = drops(0.5);
    assert!(left < 0.1 * within, "{left} of {within}");
    // The outermost material gives way at two thirds of it, but the rest still holds.
    let (nearly, _) = drops(0.9);
    assert!((1.8..3.0).contains(&(nearly / within)), "{nearly} {within}");
    let (beyond, left) = drops(1.2);
    assert!(beyond > 3.0 * nearly, "{beyond} {nearly}");
    assert!(left > 0.6 * beyond, "{left} of {beyond}");
}

#[test]
fn a_steel_bridge_that_gives_way_under_its_own_weight_starts_at_rest() {
    let site = Site {
        anchors: vec![block(-66.0, -60.0, 0.0, 3.0), block(60.0, 66.0, 0.0, 3.0)],
        ..Site::default()
    };
    let long = straight(MaterialId::Steel, &[(-63.0, 0.0, 1.0), (63.0, 0.0, 1.0)]);
    let recording = start(vec![long], site).record(30, &mut OwnWeightOnly);
    let frames = &recording.frames;
    assert!(frames[0].result.stress.iter().any(|s| s.worst() > 1.0));
    let lowest = |frame: usize| {
        let moved = &frames[frame].result.displacements;
        moved.iter().map(|u| u[1]).fold(0.0, f64::min)
    };
    assert!(lowest(0) < -1.0);
    assert!((lowest(30) / lowest(0) - 1.0).abs() < 1e-3);
}

#[test]
fn one_failure_leads_to_the_next() {
    // A timber deck too weak to span alone, held up in the middle by a post on a concrete beam.
    let deck = straight(MaterialId::Timber, &[(-13.0, 0.0, 0.5), (13.0, 0.0, 0.5)]);
    let prop = straight(MaterialId::Timber, &[(0.0, 0.2, 0.5), (0.0, -4.2, 0.5)]);
    let lower = straight(
        MaterialId::Concrete,
        &[(-13.0, -4.0, 1.0), (13.0, -4.0, 1.0)],
    );
    let mut site = banks();
    site.anchors.push(block(-16.0, -10.0, -4.0, 3.0));
    site.anchors.push(block(10.0, 16.0, -4.0, 3.0));
    let mut run = start(vec![deck, prop, lower], site);
    let mut load = Growing::on(&run, [0.0, 0.25], 2e5);
    let recording = run.record(180, &mut load);
    assert_well_formed(&recording);
    let order: Vec<Vec<usize>> = (1..recording.meshes.len())
        .map(|mesh| broken_members(&recording, mesh))
        .collect();
    assert_eq!(order[0], [2], "{order:?}");
    let deck_breaks = order.iter().position(|m| m.contains(&0));
    assert!(deck_breaks.is_some_and(|at| at > 0), "{order:?}");
    // The post they were joined by goes down with them.
    let last = &recording.frames.last().unwrap().result;
    let post = node_at(&recording.meshes[0], 0.0, -4.2);
    assert!(last.displacements[post][1] < -5.0);
}

#[test]
fn a_loose_member_falls_and_the_rest_stands() {
    // A road surface has mass as well as weight, so it falls no faster.
    let loose = Member {
        road: true,
        ..straight(MaterialId::Timber, &[(-4.0, 6.0, 0.5), (4.0, 6.0, 0.5)])
    };
    let mut run = start(vec![beam(MaterialId::Steel), loose], banks());
    let recording = run.record(60, &mut OwnWeightOnly);
    assert_eq!(recording.meshes.len(), 1);
    let mesh = &recording.meshes[0];
    let last = &recording.frames.last().unwrap().result;
    let fall = GRAVITY * 2f64.powi(2) / 2.0;
    let fallen = -last.displacements[node_at(mesh, 0.0, 6.0)][1];
    assert!((fallen / fall - 1.0).abs() < 0.01, "{fallen} not {fall}");
    // The bridge started at rest, so it has not moved at all since.
    let middle = node_at(mesh, 0.0, 0.0);
    let at_first = recording.frames[0].result.displacements[middle][1];
    assert!(at_first < 0.0);
    assert!((last.displacements[middle][1] / at_first - 1.0).abs() < 1e-3);
}

#[test]
fn a_test_recorded_in_parts_is_the_same_test() {
    let run = || {
        let run = start(vec![beam(MaterialId::Timber)], banks());
        let load = Growing::on(&run, [0.0, 0.5], 8e6);
        (run, load)
    };
    let (mut whole, mut load) = run();
    let expected = whole.record(40, &mut load);
    assert!(expected.meshes.len() > 1);
    let (mut parts, mut load) = run();
    let mut joined = Recording::default();
    for _ in 0..8 {
        let part = parts.record(5, &mut load);
        joined.meshes.extend(part.meshes);
        joined.frames.extend(part.frames);
    }
    assert_eq!(joined, expected);
}

#[test]
fn a_member_that_crosses_itself_can_be_tested() {
    // Goes across the gap, and on the way back up and over itself in a loop.
    let looped = |material| {
        let points = [
            (-13.0, 0.0),
            (3.0, 0.0),
            (3.0, 5.0),
            (-3.0, 5.0),
            (-3.0, -0.3),
            (13.0, -0.3),
        ];
        straight(material, &points.map(|(x, y)| (x, y, 1.0)))
    };
    let site = banks();
    // A second material after it shows that the parts are not mixed up.
    let light = straight(MaterialId::Timber, &[(-13.0, 1.2, 0.5), (-11.0, 1.2, 0.5)]);
    let post = straight(MaterialId::Timber, &[(-12.0, 0.0, 0.5), (-12.0, 1.3, 0.5)]);
    let structure = Structure::from(vec![looped(MaterialId::Steel), post, light]);
    let expected = Analysis::new(&structure, &site, WIDTH)
        .unwrap()
        .under_own_weight();
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    assert!(run.structure().model().sections.len() > 5);
    let recording = run.record(10, &mut OwnWeightOnly);
    let last = &recording.frames.last().unwrap().result;
    let lowest = |u: &[Vec2]| u.iter().map(|u| u[1]).fold(0.0, f64::min);
    let ratio = lowest(&last.displacements) / lowest(&expected.displacements);
    assert!((ratio - 1.0).abs() < 0.01, "{ratio}");

    // Steel gives way first, and timber snaps.
    for (material, gives_way) in [(MaterialId::Steel, true), (MaterialId::Timber, false)] {
        let mut run = start(vec![looped(material)], banks());
        let strength = material.properties().tensile_strength;
        let mut load = Growing::on(&run, [0.0, 0.0], 0.8 * strength);
        let recording = run.record(60, &mut load);
        assert_well_formed(&recording);
        assert!(!run.is_stuck());
        assert!(recording.meshes.len() > 1);
        let most = (recording.frames.iter().take_while(|f| f.mesh == 0))
            .flat_map(|f| &f.result.stress)
            .fold(0.0f64, |a, s| a.max(s.worst()));
        assert_eq!(most > 1.2, gives_way, "{most}");
    }
}

#[test]
fn an_impossible_structure_is_refused() {
    let point = straight(MaterialId::Steel, &[(0.0, 0.0, 1.0)]);
    let structure = Structure::from(vec![beam(MaterialId::Steel), point]);
    let error = TestRun::new(&structure, &banks(), WIDTH).err();
    assert!(matches!(error, Some(SimError::Shape { member: 1, .. })));
    // Nothing built is fine, and nothing happens.
    let recording = start(vec![], banks()).record(3, &mut OwnWeightOnly);
    assert_eq!(recording.frames.len(), 4);
    assert!(recording.meshes[0].nodes.is_empty());
}

#[test]
fn a_slender_beam_breaks_and_leaves_its_pilings_whole() {
    // Their concrete is weaker than the timber built into it, but there is far more of it.
    let weak = |from, to| Anchor {
        body: straight(MaterialId::Concrete, &[(from, 0.0, 3.0), (to, 0.0, 3.0)]),
        goes_on: None,
    };
    let site = Site {
        anchors: vec![weak(-16.0, -10.0), weak(10.0, 16.0)],
        ..Site::default()
    };
    let slender = straight(MaterialId::Timber, &[(-13.0, 0.0, 0.5), (13.0, 0.0, 0.5)]);
    let mut run = start(vec![slender], site);
    let built = run.structure().model().mesh.nodes.len();
    let mut load = Growing::on(&run, [0.0, 0.25], 5e6);
    let recording = run.record(45, &mut load);
    assert!(recording.meshes.len() > 1);
    assert!(!run.is_stuck());
    assert_well_formed(&recording);
    // Every copied node is one of the member's.
    let mesh = &run.structure().model().mesh;
    for node in built..mesh.nodes.len() {
        let mut owners = mesh.elements.iter().filter(|e| e.nodes.contains(&node));
        assert!(owners.all(|e| e.section == 0));
    }
}

#[test]
fn the_ground_never_gives_way() {
    /// Pushes a steel anchor sideways, far beyond what its steel takes, then lets go.
    struct Shove(MaterialPoint);
    impl LoadCase for Shove {
        fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
            vec![Force {
                at: self.0,
                newtons: [if time < 0.2 { 4e9 } else { 0.0 }, 0.0],
            }]
        }
    }
    let mut run = start(vec![beam(MaterialId::Timber)], banks());
    let mesh = &run.structure().model().mesh;
    let element = mesh.elements.iter().position(|e| e.section == 1).unwrap();
    let at = MaterialPoint {
        element,
        local: [0.0, 0.0],
    };
    run.record(6, &mut Shove(at));
    let pushed = run.structure().displacement_at(at)[0];
    run.record(30, &mut Shove(at));
    let left = run.structure().displacement_at(at)[0];
    assert!(pushed > 5e-4, "{pushed}");
    assert!(left.abs() < 0.02 * pushed, "{left} of {pushed}");
}

#[test]
fn a_test_that_cannot_go_on_says_so() {
    struct Absurd;
    impl LoadCase for Absurd {
        fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
            let at = MaterialPoint {
                element: 0,
                local: [0.0, 0.0],
            };
            let newtons = [0.0, if time > 0.2 { -1e20 } else { 0.0 }];
            vec![Force { at, newtons }]
        }
    }
    let mut run = start(vec![beam(MaterialId::Steel)], banks());
    let recording = run.record(30, &mut Absurd);
    assert!(run.is_stuck());
    assert_well_formed(&recording);
    assert_eq!(recording.frames.last().unwrap().time, 0.2);
    assert_eq!(run.record(5, &mut Absurd), Recording::default());
}

#[test]
fn a_part_that_can_swing_does_not_prop_up_the_bridge() {
    // The second member only just overlaps the deck, so it is hinged there.
    let deck = beam(MaterialId::Steel);
    let hanger = straight(MaterialId::Steel, &[(0.0, -0.627, 0.5), (3.0, -3.5, 0.5)]);
    let mut run = start(vec![deck, hanger], banks());
    let recording = run.record(60, &mut OwnWeightOnly);
    let middle = node_at(&recording.meshes[0], 0.0, 0.0);
    let droop = |frame: usize| recording.frames[frame].result.displacements[middle][1];
    // Its weight comes on slowly. Held at rest it would droop 2.6 mm, and half as much again if let
    // go at once.
    assert_eq!(droop(0), 0.0);
    let lowest = (0..=60).map(droop).fold(0.0, f64::min);
    assert!((-0.0032..-0.0024).contains(&lowest), "{lowest}");
}

#[test]
fn loose_members_joined_together_fall_without_strain() {
    let post = straight(MaterialId::Steel, &[(-9.5, 9.0, 0.5), (-9.5, 11.0, 0.5)]);
    let long = straight(
        MaterialId::Concrete,
        &[(-10.0, 10.0, 0.5), (10.0, 10.0, 0.5)],
    );
    for members in [vec![post.clone(), long.clone()], vec![long, post]] {
        let recording = start(members, banks()).record(30, &mut OwnWeightOnly);
        assert_eq!(recording.meshes.len(), 1);
        let last = &recording.frames.last().unwrap().result;
        assert!(last.stress.iter().all(|s| s.worst() < 0.01));
        let fall = -GRAVITY / 2.0;
        assert!(
            last.displacements
                .iter()
                .all(|u| (u[1] / fall - 1.0).abs() < 0.01)
        );
    }
}

/// A load that is put on gently and then stays.
struct Standing {
    at: MaterialPoint,
    newtons: f64,
}

impl LoadCase for Standing {
    fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
        vec![Force {
            at: self.at,
            newtons: [0.0, -self.newtons * (time / 2.0).min(1.0)],
        }]
    }
}

#[test]
fn a_standing_load_passes_if_the_beam_is_stiff_enough() {
    let newtons = 1e6;
    let steel = MaterialId::Steel.properties();
    // Built in at both ends: PL³/192EI. The span is 20 times the depth, so shear adds about 3%, and
    // the banks give way a little.
    let inertia = WIDTH / 12.0;
    let expected = newtons * 20f64.powi(3) / (192.0 * steel.youngs_modulus * inertia);
    let verdict = |limit: f64| {
        let mut run = start(vec![beam(MaterialId::Steel)], banks());
        let at = Growing::on(&run, [0.0, 0.0], 0.0).at;
        let rule = PassRule::LoadStays {
            load: 0,
            limit,
            at: 4.0,
        };
        let mut judge = Judge::new(&[rule], 0, 1, &Design::default()).unwrap();
        let mut load = Standing { at, newtons };
        for frame in 0..=4 * FRAMES_PER_SECOND {
            if frame > 0 {
                run.record(1, &mut load);
            }
            let [x, y] = run.structure().displacement_at(at);
            judge.see(&Moment {
                time: frame as f64 / FRAMES_PER_SECOND as f64,
                vehicles: vec![],
                loads: vec![Point { x, y }],
                stress: 0.0,
            });
        }
        judge.verdict()
    };
    // The beam already sags by more than this under its own weight, which does not count.
    assert_eq!(verdict(1.1 * expected), Verdict::Passed);
    assert_eq!(verdict(0.95 * expected), Verdict::Failed);
}

/// A member that a circle holds to the ground at each of these places along the x axis.
fn on_circles(member: Member, radius: f64, places: &[f64]) -> Structure {
    let circle = |&x: &f64| Member {
        curve: CurveType::Circle,
        ..straight(MaterialId::Steel, &[(x, 0.0, 2.0 * radius)])
    };
    Structure::from([vec![member], places.iter().map(circle).collect()].concat())
}

#[test]
fn a_bridge_on_circles_snaps_in_the_middle_under_half_the_load() {
    let site = Site {
        anchors: vec![block(-11.0, -9.0, 0.0, 3.0), block(9.0, 11.0, 0.0, 3.0)],
        ..Site::default()
    };
    let beam = straight(MaterialId::Timber, &[(-11.0, 0.0, 1.0), (11.0, 0.0, 1.0)]);
    let mut run = TestRun::new(&on_circles(beam, 0.2, &[-10.0, 10.0]), &site, WIDTH).unwrap();
    let mut load = Growing::on(&run, [0.0, 0.5], 2.5e6);
    let recording = run.record(60, &mut load);
    assert_well_formed(&recording);
    let first = recording.frames.iter().find(|f| f.mesh == 1).unwrap();
    // Free to turn at the circles, 20 m apart: PL/4 at midspan, over bd²/6.
    let strength = MaterialId::Timber.properties().tensile_strength;
    let expected = strength * WIDTH / 6.0 * 4.0 / 20.0 / 2.5e6;
    let ratio = first.time / expected;
    assert!((0.8..1.1).contains(&ratio), "{} not {expected}", first.time);
    // The two halves hang from their circles.
    let last = recording.frames.last().unwrap();
    let mesh = &recording.meshes[0];
    assert!(last.result.displacements[node_at(mesh, 0.0, -0.5)][1] < -1.0);
    for x in [-10.0, 10.0] {
        let [dx, dy] = last.result.displacements[node_at(mesh, x, 0.2)];
        assert!(dx.hypot(dy) < 0.3, "{dx}, {dy}");
    }
}

#[test]
fn merged_beams_snap_under_the_load_that_breaks_one_solid() {
    let site = Site {
        anchors: vec![block(-14.0, -10.0, 0.0, 4.0), block(10.0, 14.0, 0.0, 4.0)],
        ..Site::default()
    };
    let beam = |y: f64, height: f64| {
        straight(MaterialId::Timber, &[(-13.5, y, height), (13.5, y, height)])
    };
    let snaps_at = |members: Vec<Member>| {
        let mut run = TestRun::new(&Structure::from(members), &site, WIDTH).unwrap();
        let mut load = Growing::on(&run, [0.0, 0.75], 1e7);
        let recording = run.record(75, &mut load);
        assert_well_formed(&recording);
        let first = recording.frames.iter().find(|f| f.mesh == 1).unwrap();
        // At least one half falls, and what is left of either beam does not hold it back.
        let sunk = |x: f64| {
            let mesh = &recording.meshes[0];
            let last = recording.frames.last().unwrap();
            last.result.displacements[node_at(mesh, x, 0.0)][1]
        };
        assert!(sunk(-1.5).min(sunk(1.5)) < -5.0);
        first.time
    };
    let solid = snaps_at(vec![beam(0.0, 1.5)]);
    let merged = snaps_at(vec![beam(-0.25, 1.0), beam(0.25, 1.0)]);
    assert!((merged / solid - 1.0).abs() < 0.12, "{merged} not {solid}");
}

#[test]
fn a_member_on_one_circle_swings_down_around_it() {
    let site = Site {
        anchors: vec![block(-1.0, 1.0, 0.0, 2.0)],
        ..Site::default()
    };
    // The circle is in the middle of the first metre, which is in the ground.
    let bar = straight(MaterialId::Steel, &[(0.0, 0.0, 0.5), (5.0, 0.0, 0.5)]);
    let mut run = TestRun::new(&on_circles(bar, 0.1, &[0.5]), &site, WIDTH).unwrap();
    let recording = run.record(75, &mut OwnWeightOnly);
    assert_eq!(recording.meshes.len(), 1);
    let mesh = &recording.meshes[0];
    let place = |frame: &bh_sim::Frame, x: f64| {
        let node = node_at(mesh, x, 0.0);
        let [dx, dy] = frame.result.displacements[node];
        [mesh.nodes[node][0] + dx, mesh.nodes[node][1] + dy]
    };
    let mut lowest = 0.0f64;
    for frame in &recording.frames {
        let tip = place(frame, 5.0);
        let off = (tip[0] - 0.5).hypot(tip[1]) - 4.5;
        assert!(off.abs() < 0.02, "{off} from its circle");
        lowest = lowest.min(tip[1]);
    }
    assert!(lowest < -4.4, "{lowest}");
    // Its weight comes on over a second, and stays in the middle of the bar.
    let hole = std::f64::consts::PI * 0.1 * 0.1;
    let own = MaterialId::Steel.properties().density * GRAVITY * (2.5 - hole) * WIDTH;
    for (frame, share) in [(0, 0.0), (15, 0.5), (60, 1.0)] {
        let frame = &recording.frames[frame];
        let weight = frame.result.weights[0];
        assert!((weight.newtons[1] + share * own).abs() < 1e-3 * own);
        let middle = place(frame, 2.5);
        for c in [0, 1] {
            assert!((weight.at[c] + weight.shift[c] - middle[c]).abs() < 0.03);
        }
    }
}

#[test]
fn a_part_slides_down_another_and_falls_off_its_end() {
    // A ramp of steel, at a third of its length downwards, that starts in the ground.
    let site = Site {
        anchors: vec![block(-3.0, 0.0, 1.0, 4.0)],
        ..Site::default()
    };
    let ramp = straight(MaterialId::Steel, &[(-3.0, 1.0, 1.0), (9.0, -3.0, 1.0)]);
    // Lies along the ramp with a quarter of its height in it, from 1 m to 3 m along it.
    let (cos, sin) = (3.0 / 10f64.sqrt(), 1.0 / 10f64.sqrt());
    let on_top = |x: f64| {
        let up = 0.75;
        (x + up * sin, -x / 3.0 + up * cos, 1.0)
    };
    let sledge = straight(MaterialId::Timber, &[on_top(1.0), on_top(3.0)]);
    let structure = Structure {
        members: vec![ramp, sledge],
        joints: vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 2.0, y: 0.0 },
            joint: JointType::Slide {
                kept: Some(PartId::Member(0)),
            },
        }],
        ..Structure::default()
    };
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    let recording = run.record(91, &mut OwnWeightOnly);
    let mesh = &recording.meshes[0];
    let nodes = mesh.members[1].clone();
    let moved = |time: f64| {
        let frame = &recording.frames[(time * FRAMES_PER_SECOND as f64) as usize];
        let sum = (frame.result.displacements[nodes.clone()].iter())
            .fold([0.0, 0.0], |sum, u| [sum[0] + u[0], sum[1] + u[1]]);
        let [x, y] = sum.map(|v| v / nodes.len() as f64);
        [x * cos - y * sin, x * sin + y * cos]
    };
    // The weight comes on over the first second, because nothing keeps it there.
    let speed_up = [1.2, 1.5, 1.8].map(|time| moved(time)[0]);
    let measured = (speed_up[2] - 2.0 * speed_up[1] + speed_up[0]) / 0.3f64.powi(2);
    assert!((measured / (9.81 * sin) - 1.0).abs() < 0.05, "{measured}");
    assert!(moved(1.8)[1].abs() < 0.05, "{:?}", moved(1.8));
    // It is over the end, and falls.
    let [along, off] = moved(3.0);
    assert!(along > 8.0 && off < -0.3, "{along}, {off}");
}

#[test]
fn a_beam_that_tips_on_a_post_is_not_shot_off_it() {
    // Found by trying random designs: a deep block on a post in a beam, all loose on each other.
    let timber = |curve, points: &[(f64, f64, f64)]| Member {
        curve,
        ..straight(MaterialId::Timber, points)
    };
    use CurveType::{Smooth, Straight};
    let members = vec![
        timber(
            Straight,
            &[(-13.0, 0.2, 0.402), (-3.0, -0.5, 0.402), (14.0, 0.2, 0.402)],
        ),
        timber(Straight, &[(-4.5, 1.0, 1.203), (2.42, 1.0, 1.203)]),
        timber(Smooth, &[(-1.0, -7.5, 1.243), (-1.0, 1.5, 1.243)]),
    ];
    let site = Site {
        anchors: vec![
            block(-16.0, -10.0, -1.5, 3.0),
            block(10.0, 16.0, -1.5, 3.0),
            block(-2.0, 2.0, -8.0, 2.0),
        ],
        ..Site::default()
    };
    let slide = |a, b, kept| JointSetting {
        between: [a, b],
        near: Point { x: 0.0, y: 0.0 },
        joint: JointType::Slide { kept: Some(kept) },
    };
    let member = PartId::Member;
    let joints = vec![
        slide(member(0), member(2), member(0)),
        slide(member(1), member(2), member(2)),
        slide(member(2), PartId::Anchor(2), PartId::Anchor(2)),
        slide(member(0), PartId::Anchor(1), PartId::Anchor(1)),
    ];
    let mut run = TestRun::new(
        &Structure {
            members,
            joints,
            ..Structure::default()
        },
        &site,
        WIDTH,
    )
    .unwrap();
    let mut fastest = 0.0f64;
    for _ in 0..60 {
        run.record(1, &mut OwnWeightOnly);
        assert!(!run.is_stuck());
        let speeds = run
            .structure()
            .velocities()
            .iter()
            .map(|[x, y]| x.hypot(*y));
        fastest = speeds.fold(fastest, f64::max);
    }
    // As fast as from a fall of 2 s, at most.
    assert!((1.0..25.0).contains(&fastest), "{fastest} m/s");
}

/// A joint that is the only one between its two parts.
fn joined(a: PartId, b: PartId, joint: JointType) -> Vec<JointSetting> {
    vec![JointSetting {
        between: [a, b],
        near: Point { x: 0.0, y: 0.0 },
        joint,
    }]
}

/// Pulls evenly on the whole of the first member, harder and harder.
struct Pull {
    elements: usize,
    newtons_per_second: f64,
}

impl LoadCase for Pull {
    fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
        let down = self.newtons_per_second * time / self.elements as f64;
        (0..self.elements)
            .map(|element| Force {
                at: MaterialPoint {
                    element,
                    local: [0.0, 0.0],
                },
                newtons: [0.0, -down],
            })
            .collect()
    }
}

/// Pulls the only member down until the bond of its only joint has all let go. Tells how hard that
/// was, as a share of `expected`.
fn pulled_off(structure: &Structure, site: &Site, expected: f64) -> f64 {
    let mut run = TestRun::new(structure, site, WIDTH).unwrap();
    // Slow enough for the pull to be even.
    let rate = expected / 2.0;
    let elements = &run.structure().model().mesh.elements;
    let mut load = Pull {
        elements: elements.iter().filter(|e| e.section == 0).count(),
        newtons_per_second: rate,
    };
    for _ in 0..120 {
        for frame in run.record(1, &mut load).frames {
            assert_eq!(frame.mesh, 0, "a member broke");
            let [bond] = frame.result.bonds[..] else {
                panic!("one joint has a bond");
            };
            assert_eq!(bond.joint, 0);
            if bond.left == 0.0 {
                assert_eq!(bond.used, 0.0);
                return frame.time * rate / expected;
            }
        }
    }
    panic!("it holds");
}

#[test]
fn a_glued_block_is_pulled_off_a_ceiling() {
    // Its top goes a quarter of a metre into the bank, which keeps the space.
    let site = Site {
        anchors: vec![block(-4.0, 4.0, 3.0, 2.0)],
        ..Site::default()
    };
    let hung = |joint| Structure {
        members: vec![straight(
            MaterialId::Steel,
            &[(-1.0, 1.75, 1.0), (1.0, 1.75, 1.0)],
        )],
        joints: joined(PartId::Member(0), PartId::Anchor(0), joint),
        ..Structure::default()
    };
    let kept = Some(PartId::Anchor(0));
    // Two metres long. It also carries its own weight, less than 1% of that.
    let glue = 10e6 * 2.0 * WIDTH;
    let share = pulled_off(&hung(JointType::Glued { kept }), &site, glue);
    // The glue near the middle, above the pull, takes a little more than the rest.
    assert!((0.8..1.02).contains(&share), "{share} of its strength");
    // Without glue it falls at once.
    let slides = hung(JointType::Slide { kept });
    let mut run = TestRun::new(&slides, &site, WIDTH).unwrap();
    let frame = run.record(30, &mut OwnWeightOnly).frames.pop().unwrap();
    assert!(frame.result.bonds.is_empty());
    assert!(frame.result.displacements[0][1] < -1.0);
}

#[test]
fn a_bolted_plate_is_pulled_out_of_its_seat() {
    // It sits half a metre deep in the underside of a bank.
    let concrete = straight(MaterialId::Concrete, &[(-4.0, 3.0, 2.0), (4.0, 3.0, 2.0)]);
    let site = Site {
        anchors: vec![Anchor {
            body: concrete,
            goes_on: None,
        }],
        ..Site::default()
    };
    let plate = Structure {
        members: vec![straight(
            MaterialId::Steel,
            &[(-1.0, 2.0, 1.0), (1.0, 2.0, 1.0)],
        )],
        joints: vec![],
        ..Structure::default()
    };
    // Anchor bolts along its top and both ends.
    let bolts = ANCHOR_BOLTS * (2.0 + 2.0 * 0.5) * WIDTH;
    let share = pulled_off(&plate, &site, bolts);
    assert!((0.8..1.02).contains(&share), "{share} of its strength");
}

#[test]
fn the_ground_bears_what_is_bolted_to_it_however_hard_that_is_pressed_down() {
    let column = |joint| Structure {
        members: vec![straight(
            MaterialId::Steel,
            &[(-1.0, 0.25, 1.0), (1.0, 0.25, 1.0)],
        )],
        joints: joined(PartId::Member(0), PartId::Anchor(0), joint),
        ..Structure::default()
    };
    let concrete = straight(MaterialId::Concrete, &[(-4.0, -1.5, 3.0), (4.0, -1.5, 3.0)]);
    let site = Site {
        anchors: vec![Anchor {
            body: concrete,
            goes_on: None,
        }],
        ..Site::default()
    };
    let mut run = TestRun::new(&column(JointType::Bolted), &site, WIDTH).unwrap();
    // More than three times what the bolts would take the other way.
    let bolts = ANCHOR_BOLTS * (2.0 + 2.0 * 0.25) * WIDTH;
    let elements = &run.structure().model().mesh.elements;
    let mut load = Pull {
        elements: elements.iter().filter(|e| e.section == 0).count(),
        newtons_per_second: 3.0 * bolts,
    };
    let recording = run.record(70, &mut load);
    let end = &recording.frames.last().unwrap().result;
    assert_eq!(end.bonds[0].left, 1.0);
    let deepest = (end.displacements.iter()).fold(0.0, |least: f64, [_, y]| least.min(*y));
    assert!(deepest > -0.01, "{deepest}");
}

/// Lifts the only member harder and harder until its bolts have let go, and then no more.
struct Lift {
    pull: Pull,
    lets_go: f64,
}

impl LoadCase for Lift {
    fn forces(&mut self, structure: &Motion, time: f64) -> Vec<Force> {
        if structure.model().bonds[0].spots.is_empty() {
            self.lets_go = self.lets_go.min(time);
            return vec![];
        }
        self.pull.forces(structure, time)
    }
}

#[test]
fn a_block_whose_anchor_bolts_have_failed_drops_back_into_its_seat() {
    let concrete = straight(MaterialId::Concrete, &[(-4.0, -1.5, 3.0), (4.0, -1.5, 3.0)]);
    let site = Site {
        anchors: vec![Anchor {
            body: concrete,
            goes_on: None,
        }],
        ..Site::default()
    };
    let block = straight(MaterialId::Steel, &[(-1.0, 0.0, 1.0), (1.0, 0.0, 1.0)]);
    let mut run = start(vec![block], site);
    let elements = &run.structure().model().mesh.elements;
    let mut load = Lift {
        pull: Pull {
            elements: elements.iter().filter(|e| e.section == 0).count(),
            newtons_per_second: -ANCHOR_BOLTS * 3.0 * WIDTH,
        },
        lets_go: f64::INFINITY,
    };
    let recording = run.record(300, &mut load);
    assert!(load.lets_go < 2.0, "{}", load.lets_go);
    let heights = |frame: &bh_sim::Frame| -> Vec<f64> {
        (frame.result.displacements.iter())
            .map(|[_, y]| *y)
            .collect()
    };
    let highest = (recording.frames.iter().flat_map(heights)).fold(0.0, f64::max);
    // Further than the 0.4 mm that the bolts give.
    assert!(highest > 0.0005, "{highest}");
    let end = heights(recording.frames.last().unwrap());
    assert!(end.iter().all(|y| y.abs() < 0.02), "{end:?}");
}

#[test]
fn a_piling_that_is_pulled_too_hard_snaps_and_takes_what_is_glued_to_it_along() {
    // A concrete post, 1 m wide and held underneath, with a steel cap on it.
    let post = straight(MaterialId::Concrete, &[(-0.5, -2.0, 4.0), (0.5, -2.0, 4.0)]);
    let site = Site {
        anchors: vec![Anchor {
            body: post,
            goes_on: None,
        }],
        ..Site::default()
    };
    let cap = straight(MaterialId::Steel, &[(-0.5, 0.0, 1.0), (0.5, 0.0, 1.0)]);
    let strength = MaterialId::Concrete.properties().tensile_strength * WIDTH;
    let pulled = |joint| {
        let structure = Structure {
            members: vec![cap.clone()],
            joints: joined(PartId::Member(0), PartId::Anchor(0), joint),
            ..Structure::default()
        };
        let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
        let elements = &run.structure().model().mesh.elements;
        let mut load = Pull {
            elements: elements.iter().filter(|e| e.section == 0).count(),
            newtons_per_second: -strength,
        };
        let recording = run.record(60, &mut load);
        assert_well_formed(&recording);
        recording
    };

    let glued = pulled(JointType::Glued { kept: None });
    let first = glued.frames.iter().find(|f| f.mesh == 1).unwrap();
    // Glue holds more than concrete does. The weight of the cap and some of the post help.
    assert!((0.8..1.15).contains(&first.time), "{}", first.time);
    let last = glued.frames.last().unwrap();
    // Hardly any of the glue has come off.
    assert!(last.result.bonds[0].left > 0.7);
    let mesh = glued.meshes.last().unwrap();
    // The members are whole.
    assert_eq!(mesh.nodes, glued.meshes[0].nodes);
    assert!(mesh.pilings.nodes.len() > glued.meshes[0].pilings.nodes.len());
    let highest = |frame: &bh_sim::Frame| {
        (frame.result.pilings.iter()).fold(0.0f64, |most, state| most.max(state.displacement[1]))
    };
    assert!(highest(last) > 0.1, "{}", highest(last));

    // Bolts let go first, and leave the post as it was.
    let bolted = pulled(JointType::Bolted);
    assert_eq!(bolted.meshes.len(), 1);
    assert!(bolted.frames.last().unwrap().result.bonds[0].left < 1.0);
    assert!(highest(bolted.frames.last().unwrap()) < 0.001);
}

/// Pushes the first member to the left and the second to the right, harder and harder.
struct Apart {
    newtons_per_second: f64,
}

impl LoadCase for Apart {
    fn forces(&mut self, structure: &Motion, time: f64) -> Vec<Force> {
        let elements = &structure.model().mesh.elements;
        [(0, -1.0), (1, 1.0)]
            .into_iter()
            .flat_map(|(section, way)| {
                let own: Vec<usize> = (0..elements.len())
                    .filter(|&e| elements[e].section == section)
                    .collect();
                let push = way * self.newtons_per_second * time / own.len() as f64;
                own.into_iter().map(move |element| Force {
                    at: MaterialPoint {
                        element,
                        local: [0.0; 2],
                    },
                    newtons: [push, 0.0],
                })
            })
            .collect()
    }
}

#[test]
fn a_narrow_piling_splits_between_two_posts_that_are_pushed_apart() {
    // 2 m wide and 4 m deep, with both posts glued 1 m into its top.
    let block = straight(MaterialId::Concrete, &[(-1.0, -2.0, 4.0), (1.0, -2.0, 4.0)]);
    let site = Site {
        anchors: vec![Anchor {
            body: block,
            goes_on: None,
        }],
        ..Site::default()
    };
    let post = |x: f64| straight(MaterialId::Steel, &[(x, -1.0, 0.25), (x, 0.25, 0.25)]);
    let glued = |member| {
        joined(
            PartId::Member(member),
            PartId::Anchor(0),
            JointType::Glued { kept: None },
        )
    };
    let structure = Structure {
        members: vec![post(-0.5), post(0.5)],
        joints: [glued(0), glued(1)].concat(),
        ..Structure::default()
    };
    let mut run = TestRun::new(&structure, &site, WIDTH).unwrap();
    let mut load = Apart {
        newtons_per_second: 3e6 * WIDTH,
    };
    let recording = run.record(90, &mut load);
    assert_well_formed(&recording);
    let broke = recording.frames.iter().position(|f| f.mesh == 1).unwrap();
    // It does not take much more than it can before it cracks.
    let used = |frame: &bh_sim::Frame| {
        (frame.result.pilings.iter()).fold(0.0f64, |most, state| most.max(state.stress.worst()))
    };
    let most = recording.frames[..broke]
        .iter()
        .map(used)
        .fold(0.0, f64::max);
    assert!((0.8..1.1).contains(&most), "{most}");
    // Both halves of the top end up apart, and what is below stays.
    let last = recording.frames.last().unwrap();
    let nodes = &recording.meshes[last.mesh].pilings.nodes;
    let shift = |left: bool| {
        (nodes.iter().zip(&last.result.pilings))
            .filter(|([x, y], _)| (*x < -0.9) == left && (*x > 0.9) != left && *y == 0.0)
            .map(|(_, state)| state.displacement[0])
            .fold(
                0.0,
                |most: f64, x| if x.abs() > most.abs() { x } else { most },
            )
    };
    assert!(
        shift(true) < -0.01 && shift(false) > 0.01,
        "{} {}",
        shift(true),
        shift(false)
    );
}
