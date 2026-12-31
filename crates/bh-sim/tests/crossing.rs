//! Vehicles driving over designs as a player would draw them.

use bh_model::{
    Achievement, Anchor, Axle, Challenge, CurveType, Design, JointSetting, JointType, Judge,
    MaterialId, Member, Outcome, PartId, PassRule, Placement, Point, Reason, Route, Site, Standing,
    Station, Structure, Vehicle, Verdict, structure_cost,
};
use bh_sim::{
    AnalysisMesh, Crossing, CrossingRecording, Driving, FRAMES_PER_SECOND, SimError, Support,
    Trial, VehicleState, ramps, with_road,
};

const GRAVITY: f64 = 9.81;
const WIDTH: f64 = 4.0;
/// Between the banks.
const SPAN: f64 = 20.0;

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

/// Marked as road by the player.
fn road(member: Member) -> Member {
    Member {
        road: true,
        ..member
    }
}

/// A level deck from bank to bank, with its top half its height above them.
fn deck(material: MaterialId, height: f64) -> Member {
    let points = [(-13.0, 0.0, height), (13.0, 0.0, height)];
    member(material, CurveType::Straight, &points)
}

/// Two banks with their tops at zero.
fn banks() -> Site {
    let block = |from, to| Anchor {
        body: member(
            MaterialId::Steel,
            CurveType::Straight,
            &[(from, -2.0, 4.0), (to, -2.0, 4.0)],
        ),
        goes_on: None,
    };
    Site {
        anchors: vec![block(-14.0, -10.0), block(10.0, 14.0)],
        ..Site::default()
    }
}

fn truck(tonnes: f64) -> Vehicle {
    Vehicle {
        axles: vec![
            Axle {
                position: 0.0,
                mass: 400.0 * tonnes,
            },
            Axle {
                position: 4.0,
                mass: 600.0 * tonnes,
            },
        ],
        centre_height: 1.4,
        speed: 6.0,
    }
}

/// Heavier, slower and longer.
fn three_axles() -> Vehicle {
    Vehicle {
        axles: [(0.0, 6e3), (3.8, 9e3), (5.1, 9e3)]
            .map(|(position, mass)| Axle { position, mass })
            .to_vec(),
        centre_height: 1.4,
        speed: 4.0,
    }
}

const ROUTE: Route = Route {
    from: Point { x: -14.0, y: 0.0 },
    to: Point { x: 14.0, y: 0.0 },
};

fn start(members: Vec<Member>, vehicle: &Vehicle) -> Crossing {
    Crossing::new(&Structure::from(members), &banks(), WIDTH, vehicle, &ROUTE).unwrap()
}

fn seconds(seconds: f64) -> usize {
    (seconds * FRAMES_PER_SECOND as f64) as usize
}

fn node_at(mesh: &AnalysisMesh, x: f64, y: f64) -> usize {
    (mesh.nodes.iter())
        .position(|p| (p[0] - x).hypot(p[1] - y) < 1e-6)
        .expect("a node there")
}

fn assert_paired(recording: &CrossingRecording) {
    let CrossingRecording { structure, vehicle } = recording;
    assert_eq!(structure.frames.len(), vehicle.len());
    for (frames, states) in structure.frames.windows(2).zip(vehicle.windows(2)) {
        if frames[0].time == frames[1].time {
            assert_eq!(states[0], states[1]);
        } else {
            assert_ne!(states[0], states[1]);
        }
    }
}

fn pressing(state: &VehicleState) -> f64 {
    state.wheels.iter().map(|w| w.pressing).sum()
}

fn record(members: Vec<Member>, vehicle: &Vehicle, time: f64) -> CrossingRecording {
    let mut crossing = start(members, vehicle);
    let recording = crossing.record(seconds(time));
    assert!(!crossing.is_stuck());
    assert_paired(&recording);
    recording
}

#[test]
fn stress_under_a_crossing_truck_follows_the_influence_line() {
    // With its top level with the banks, so that nothing bumps.
    let height = 1.0;
    let mut level = deck(MaterialId::Steel, height);
    for station in &mut level.stations {
        station.position.y = -height / 2.0;
    }
    let recording = record(vec![level], &truck(40.0), 9.0);
    assert_eq!(recording.structure.meshes.len(), 1);
    let middle = node_at(&recording.structure.meshes[0], 0.0, -height);
    let strength = MaterialId::Steel.properties().tensile_strength;
    let at_rest = recording.structure.frames[0].result.stress[middle].signed();
    // Built in at both banks, a load P at a distance a from the nearer one bends the middle by
    // Pa²/2L.
    let bends = |distance: f64, load: f64| {
        let a = (SPAN / 2.0 - distance.abs()).max(0.0);
        load * a * a / (2.0 * SPAN)
    };
    let section = WIDTH * height * height / 6.0;
    let largest = bends(0.0, 40e3 * GRAVITY) / section;
    for (frame, state) in recording.structure.frames.iter().zip(&recording.vehicle) {
        let moment: f64 = (state.wheels.iter().zip([16e3, 24e3]))
            .map(|(wheel, mass)| bends(wheel.bottom[0], mass * GRAVITY))
            .sum();
        let found = (frame.result.stress[middle].signed() - at_rest) * strength;
        let error = (found - moment / section).abs() / largest;
        assert!(error < 0.05, "at {}: off by {error}", frame.time);
        // The wheels stay on the deck, wherever it goes.
        for wheel in &state.wheels {
            assert!((wheel.bottom[1] - wheel.shift[1]).abs() < 1e-3, "{wheel:?}");
        }
    }
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
}

#[test]
fn a_strong_deck_carries_the_truck_across() {
    let recording = record(vec![deck(MaterialId::Steel, 1.0)], &truck(40.0), 18.0);
    assert_eq!(recording.structure.meshes.len(), 1);
    let end = recording.vehicle.last().unwrap();
    assert_eq!(
        (end.driving, end.support()),
        (Driving::Arrived, Support::AllWheels)
    );
    // It has come to a stop on the road.
    assert!(end.velocity[0].abs() < 0.1 && (end.position[1] - 1.4).abs() < 0.01);
    assert!((pressing(end) / (40e3 * GRAVITY) - 1.0).abs() < 0.01);
}

#[test]
fn the_ground_holds_up_the_deck_and_the_truck_on_it() {
    let recording = record(vec![deck(MaterialId::Steel, 1.0)], &truck(40.0), 18.0);
    let mut moments = 0;
    for (frame, vehicle) in recording.structure.frames.iter().zip(&recording.vehicle) {
        // Where it gets on and off, the deck shakes too much to compare.
        if (vehicle.wheels.iter()).any(|w| w.bottom[0].abs() > SPAN / 2.0 - 1.0) {
            continue;
        }
        moments += 1;
        let truck = -(vehicle.wheels.iter()).fold(0.0, |sum, w| sum + w.on_structure[1]);
        let own = -frame.result.weights[0].newtons[1];
        let held = (frame.result.ground.iter()).fold(0.0, |sum, f| sum + f.newtons[1]);
        // It still bounces from the edge.
        assert!((truck / (40e3 * GRAVITY) - 1.0).abs() < 0.2, "{truck}");
        assert!(((held - own) / truck - 1.0).abs() < 0.02);
    }
    assert!(moments > FRAMES_PER_SECOND);
    // On the roads at both ends it presses on nothing that the player built.
    let on_road = |state: &VehicleState| state.wheels.iter().all(|w| w.on_structure == [0.0; 2]);
    assert!(on_road(&recording.vehicle[0]));
}

#[test]
fn a_deck_that_breaks_drops_the_truck() {
    let truck = truck(60.0);
    let recording = record(vec![deck(MaterialId::Timber, 0.25)], &truck, 7.5);
    let breaks = (recording.structure.frames.iter())
        .position(|f| f.mesh == 1)
        .expect("too weak for this truck");
    // It broke under the truck, not before it came.
    let over_the_gap = |s: &VehicleState| (s.wheels.iter()).any(|w| w.bottom[0].abs() < SPAN / 2.0);
    assert!(over_the_gap(&recording.vehicle[breaks]));
    let end = recording.vehicle.last().unwrap();
    assert_eq!(
        (end.driving, end.support()),
        (Driving::Crossing, Support::Nothing)
    );
    assert!(end.position[1] < -5.0, "{end:?}");
}

#[test]
fn a_thicker_deck_is_no_harder_to_get_onto() {
    for height in [1.25, 2.0] {
        let recording = record(vec![deck(MaterialId::Steel, height)], &truck(20.0), 16.0);
        let end = recording.vehicle.last().unwrap();
        assert_eq!(end.driving, Driving::Arrived, "{height} {end:?}");
    }
}

#[test]
fn stops_in_front_of_a_deck_too_high_to_get_onto() {
    let recording = record(vec![deck(MaterialId::Steel, 3.0)], &truck(20.0), 10.0);
    let end = recording.vehicle.last().unwrap();
    assert_eq!(
        (end.driving, end.support()),
        (Driving::Crossing, Support::AllWheels)
    );
    assert!(end.velocity[0].abs() < 0.05);
    assert!((-15.0..-13.0).contains(&end.wheels[0].bottom[0]), "{end:?}");
}

#[test]
fn slows_down_enough_for_steep_bends() {
    // A peak of 21° and one of 25°. Near the top the middle axle carries almost everything.
    for rise in [5.0, 6.0] {
        let peak = [(-13.0, 0.0, 1.0), (0.0, rise, 1.0), (13.0, 0.0, 1.0)];
        let peak = member(MaterialId::Steel, CurveType::Straight, &peak);
        for speed in [2.0, 4.0, 7.0] {
            let loaded = Vehicle {
                speed,
                ..three_axles()
            };
            let recording = record(vec![peak.clone()], &loaded, 26.0);
            let end = recording.vehicle.last().unwrap();
            assert_eq!(end.driving, Driving::Arrived, "{rise} m at {speed} m/s");
        }
    }
}

#[test]
fn crosses_every_ordinary_road() {
    use CurveType::{Smooth, Straight};
    let road = |curve, points: &[(f64, f64)], height: f64| {
        let points: Vec<_> = points.iter().map(|&(x, y)| (x, y, height)).collect();
        member(MaterialId::Steel, curve, &points)
    };
    let sag = |low, height| road(Smooth, &[(-13.0, 0.0), (0.0, low), (13.0, 0.0)], height);
    // Two members that meet at an angle, with a gap between their square ends.
    let meet = |at: f64, height| {
        vec![
            road(Straight, &[(-13.0, -2.0), (at, -1.0)], height),
            road(Straight, &[(at, -1.0), (13.0, -1.0)], height),
        ]
    };
    let down = |x: f64, y: f64, height| {
        vec![
            road(Straight, &[(-13.0, 0.0), (x, y)], height),
            road(Straight, &[(x, y), (13.0, 0.0)], height),
        ]
    };
    let designs = [
        ("sag of 2 m", vec![sag(-2.0, 1.25)]),
        ("deeper sag", vec![sag(-3.0, 1.0)]),
        ("deep and thick sag", vec![sag(-3.0, 1.5)]),
        ("steep way down", down(-11.0, -1.0, 1.0)),
        ("long way down", down(-8.0, -2.0, 1.0)),
        ("gap, 4 m high", meet(0.0, 4.0)),
        ("gap, 3.5 m high", meet(-5.0, 3.5)),
        ("gap, 3 m high", meet(-8.0, 3.0)),
        ("gap, 2.5 m high", meet(-8.0, 2.5)),
    ];
    let loaded = three_axles();
    let stopped: Vec<_> = (designs.into_iter())
        .filter_map(|(name, members)| {
            let recording = record(members, &loaded, 22.0);
            let end = recording.vehicle.last().unwrap();
            (end.driving != Driving::Arrived).then_some((name, end.position))
        })
        .collect();
    assert!(stopped.is_empty(), "{stopped:?}");
}

#[test]
fn falls_into_a_hole_but_rolls_over_a_crack() {
    // Two halves, each held by its own bank.
    let halves = |hole: f64, middle: f64, y: f64| {
        let (left, right) = (middle - hole / 2.0, middle + hole / 2.0);
        [(-13.0, left), (right, 13.0)]
            .map(|(from, to)| {
                let points = [(from, y, 1.0), (to, y, 1.0)];
                road(member(MaterialId::Steel, CurveType::Straight, &points))
            })
            .to_vec()
    };
    for (hole, speed, arrives) in [(0.5, 2.0, true), (1.0, 2.0, false), (2.0, 4.0, false)] {
        for (middle, y) in [(0.0, 0.0), (-5.0, -0.5), (6.0, -0.5)] {
            let vehicle = Vehicle {
                speed,
                ..three_axles()
            };
            let recording = record(halves(hole, middle, y), &vehicle, 24.0);
            let end = recording.vehicle.last().unwrap();
            let case = format!("{hole} m at {middle}, {speed} m/s");
            assert_eq!(end.driving == Driving::Arrived, arrives, "{case}");
            assert!(arrives || end.position[1] < -5.0, "{case}: {end:?}");
        }
    }
}

#[test]
fn drives_over_what_is_let_into_the_ground() {
    // None of these is road: a mast in the bank, and a girder that ends just below its top.
    let level = member(
        MaterialId::Steel,
        CurveType::Straight,
        &[(-11.0, -0.5, 1.0), (11.0, -0.5, 1.0)],
    );
    let mast = member(
        MaterialId::Timber,
        CurveType::Straight,
        &[(-12.5, -2.0, 1.0), (-12.5, 6.0, 1.0)],
    );
    let girder = member(
        MaterialId::Timber,
        CurveType::Straight,
        &[(-13.5, -0.5, 1.0), (-11.5, -0.5, 1.0)],
    );
    for other in [mast, girder] {
        let recording = record(vec![road(level.clone()), other], &truck(20.0), 7.0);
        let lowest =
            (recording.vehicle.iter()).fold(f64::INFINITY, |y, state| y.min(state.position[1]));
        assert!(lowest > 1.3, "{lowest}");
        assert!(recording.vehicle.last().unwrap().position[0] > 12.0);
    }
}

#[test]
fn drives_up_a_step_after_clearing_a_hole() {
    // A hole of 1 m, then a step of 0.5 m.
    let members =
        [(-13.0, -5.5, 1.0), (-4.5, 4.0, 1.0), (3.0, 13.0, 2.0)].map(|(from, to, height)| {
            let points = [(from, -0.5, height), (to, -0.5, height)];
            road(member(MaterialId::Steel, CurveType::Straight, &points))
        });
    let recording = record(members.to_vec(), &three_axles(), 20.0);
    let hops = |state: &VehicleState| {
        (state.wheels.iter()).any(|w| w.pressing == 0.0 && (-6.0..-4.0).contains(&w.bottom[0]))
    };
    assert!(recording.vehicle.iter().any(hops));
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
}

#[test]
fn a_member_that_ignores_the_deck_is_not_in_the_way() {
    // Both are road. It is so wide that going over it is less effort than hiding in it. Its own ground
    // holds it from below.
    let pillar = member(
        MaterialId::Steel,
        CurveType::Straight,
        &[(0.0, -8.0, 8.0), (0.0, 1.3, 8.0)],
    );
    let mut site = banks();
    site.anchors.push(Anchor {
        body: member(
            MaterialId::Steel,
            CurveType::Straight,
            &[(-3.0, -8.0, 4.0), (3.0, -8.0, 4.0)],
        ),
        goes_on: None,
    });
    let highest = |joint| {
        let structure = Structure {
            members: vec![road(deck(MaterialId::Steel, 1.0)), road(pillar.clone())],
            joints: vec![JointSetting {
                between: [PartId::Member(1), PartId::Member(0)],
                near: Point { x: 0.0, y: 0.0 },
                joint,
            }],
            ..Structure::default()
        };
        let vehicle = three_axles();
        let mut crossing = Crossing::new(&structure, &site, WIDTH, &vehicle, &ROUTE).unwrap();
        let recording = crossing.record(seconds(18.0));
        assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
        (recording.vehicle.iter())
            .map(|state| state.position[1])
            .fold(0.0, f64::max)
    };
    let over = highest(JointType::Merged);
    assert!(over > 2.5, "{over}");
    let past = highest(JointType::Separate);
    assert!(past < 2.1, "{past}");
}

#[test]
fn a_gap_is_not_crossed() {
    let recording = record(vec![], &truck(20.0), 4.0);
    let end = recording.vehicle.last().unwrap();
    assert_eq!(end.support(), Support::Nothing);
    assert!(end.position[1] < -5.0);
}

#[test]
fn drives_on_the_deck_and_not_up_an_arch_through_it() {
    let arch = member(
        MaterialId::Steel,
        CurveType::Smooth,
        &[(-13.0, -3.0, 0.5), (0.0, 6.0, 0.5), (13.0, -3.0, 0.5)],
    );
    for members in [
        vec![deck(MaterialId::Steel, 1.0), arch.clone()],
        vec![arch, deck(MaterialId::Steel, 1.0)],
    ] {
        let recording = record(members, &truck(20.0), 14.0);
        for state in &recording.vehicle {
            assert!((state.position[1] - 1.4).abs() < 0.8, "{state:?}");
        }
        assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
    }
}

#[test]
fn drives_only_on_what_is_marked_as_road() {
    let arch = [(-12.0, -1.0, 1.0), (0.0, 3.0, 1.0), (12.0, -1.0, 1.0)];
    let arch = member(MaterialId::Steel, CurveType::Smooth, &arch);
    let flat = deck(MaterialId::Steel, 1.0);
    // Over the arch, though the deck is flatter.
    let recording = record(vec![flat.clone(), road(arch.clone())], &three_axles(), 20.0);
    let highest = (recording.vehicle.iter()).fold(0.0f64, |most, s| most.max(s.position[1]));
    assert!(highest > 4.5, "{highest}");
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
    // Along the deck, though something too high to get onto lies over it.
    let high = [(-13.0, 1.5, 2.0), (13.0, 1.5, 2.0)];
    let high = member(MaterialId::Steel, CurveType::Straight, &high);
    let recording = record(vec![high, road(flat.clone())], &three_axles(), 20.0);
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
    // Through the deck, where the road ends halfway.
    let half = [(-13.0, 0.0, 1.0), (-4.0, 0.0, 1.0)];
    let half = road(member(MaterialId::Steel, CurveType::Straight, &half));
    let recording = record(vec![flat, half], &three_axles(), 12.0);
    let end = recording.vehicle.last().unwrap();
    assert!(end.position[1] < -5.0, "{end:?}");
}

#[test]
fn a_road_is_picked_only_if_none_is_marked() {
    let picked = |members: Vec<Member>| -> Vec<bool> {
        let structure = with_road(&Structure::from(members), &banks(), &ROUTE).unwrap();
        structure.members.iter().map(|m| m.road).collect()
    };
    let steel = |curve, points: &[(f64, f64, f64)]| member(MaterialId::Steel, curve, points);
    use CurveType::{Smooth, Straight};
    let arch = steel(
        Smooth,
        &[(-12.0, -1.0, 1.0), (0.0, 3.0, 1.0), (12.0, -1.0, 1.0)],
    );
    let flat = deck(MaterialId::Steel, 1.0);
    let post = steel(Straight, &[(0.0, -8.0, 1.0), (0.0, 0.0, 1.0)]);
    let high = steel(Straight, &[(-13.0, 1.0, 1.0), (13.0, 1.0, 1.0)]);
    let halves = [(-13.0, 0.0), (0.0, 13.0)]
        .map(|(from, to)| steel(Straight, &[(from, 0.0, 1.0), (to, 0.0, 1.0)]));
    assert_eq!(
        picked(vec![arch.clone(), flat.clone(), post.clone()]),
        [false, true, false]
    );
    assert_eq!(picked(vec![arch.clone(), post.clone()]), [true, false]);
    assert_eq!(picked(halves.to_vec()), [true, true]);
    // The truck stops in front of this one, so it has to be there for the truck.
    assert_eq!(picked(vec![high, post.clone()]), [true, false]);
    // What the player marks stays, even if it leads nowhere.
    assert_eq!(
        picked(vec![arch, flat, road(post.clone())]),
        [false, false, true]
    );
    assert_eq!(picked(vec![post]), [false]);
    assert_eq!(picked(vec![]), [false; 0]);
}

#[test]
fn an_arch_on_its_own_is_a_road() {
    // Its ends are inside the banks, which are flatter but lead nowhere.
    let arch = [(-12.0, -1.0, 1.0), (0.0, 3.0, 1.0), (12.0, -1.0, 1.0)];
    let arch = member(MaterialId::Steel, CurveType::Smooth, &arch);
    let slow = Vehicle {
        speed: 4.0,
        ..truck(20.0)
    };
    let recording = record(vec![arch], &slow, 18.0);
    let highest = (recording.vehicle.iter())
        .map(|s| s.position[1])
        .fold(0.0, f64::max);
    assert!((highest - 4.9).abs() < 0.2, "{highest}");
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
}

/// What the judge says of a test in which the truck has 15 seconds.
fn judge(members: Vec<Member>, vehicle: &Vehicle) -> Judge {
    let mut judge = Judge::new(
        &[PassRule::VehiclesCross { within: 15.0 }],
        1,
        0,
        &Design::default(),
    )
    .unwrap();
    let mut crossing = start(members, vehicle);
    for _ in 0..16 {
        for moment in crossing.record(seconds(1.0)).moments() {
            judge.see(&moment);
        }
    }
    assert!(!crossing.is_stuck());
    judge
}

#[test]
fn a_test_is_passed_when_the_truck_gets_across() {
    // Level with the banks, so that it hardly slows down.
    let points = [(-13.0, -0.5, 1.0), (13.0, -0.5, 1.0)];
    let level = member(MaterialId::Steel, CurveType::Straight, &points);
    let judge = judge(vec![level], &truck(40.0));
    assert_eq!(judge.verdict(), Verdict::Passed);
    // Its rear wheels have 28 m and its own 4 m to go, at 6 m/s or less.
    let Outcome::Met { time } = judge.outcomes()[0] else {
        unreachable!()
    };
    assert!((5.0..10.0).contains(&time), "{time}");
}

#[test]
fn a_sturdy_deck_keeps_clear_of_failure_and_a_slender_one_only_carries_the_truck() {
    let clear = Achievement::KeepsClearOfFailure { margin: 0.1 };
    let standing = |height: f64| {
        let members = vec![deck(MaterialId::Timber, height)];
        let judge = judge(members.clone(), &truck(40.0));
        assert_eq!(judge.verdict(), Verdict::Passed, "{height}");
        clear.standing(&Design::default(), Some(&judge.so_far()))
    };
    assert_eq!(standing(0.5), Standing::Earned);
    // It breaks at 0.34 m.
    assert_eq!(standing(0.36), Standing::Missed);
}

#[test]
fn a_test_is_failed_when_the_truck_falls() {
    let judge = judge(vec![deck(MaterialId::Timber, 0.25)], &truck(60.0));
    let [
        Outcome::NotMet {
            time,
            reason: Reason::VehicleFell { vehicle: 0 },
        },
    ] = judge.outcomes()
    else {
        panic!("{judge:?}")
    };
    assert!(*time < 7.5, "{time}");
    assert_eq!(judge.so_far().peak_stress, f64::INFINITY);
}

#[test]
fn a_test_is_failed_when_the_truck_is_stuck() {
    // Its top is too high above the bank to get onto.
    let points = [(-13.0, 1.0, 1.0), (13.0, 1.0, 1.0)];
    let high = member(MaterialId::Steel, CurveType::Straight, &points);
    let judge = judge(vec![high], &truck(20.0));
    let [Outcome::NotMet { time, reason }] = judge.outcomes() else {
        panic!("{judge:?}")
    };
    assert_eq!(*reason, Reason::VehicleStuck { vehicle: 0 });
    assert!(*time < 10.0, "{time}");
}

#[test]
fn a_crossing_recorded_in_parts_is_the_same_crossing() {
    let run = || start(vec![deck(MaterialId::Timber, 0.2)], &truck(60.0));
    let expected = run().record(330);
    assert!(expected.structure.meshes.len() > 1);
    let mut joined = CrossingRecording::default();
    let mut crossing = run();
    for _ in 0..110 {
        let part = crossing.record(3);
        joined.structure.meshes.extend(part.structure.meshes);
        joined.structure.frames.extend(part.structure.frames);
        joined.vehicle.extend(part.vehicle);
    }
    assert_eq!(joined, expected);
}

#[test]
fn a_vehicle_or_route_that_makes_no_sense_is_refused() {
    let (a, b) = (Point { x: 0.0, y: 0.0 }, Point { x: 1.0, y: 0.0 });
    let unicycle = Vehicle {
        axles: truck(1.0).axles[..1].to_vec(),
        ..truck(1.0)
    };
    let backwards = Route { from: b, to: a };
    let forwards = Route { from: a, to: b };
    for (vehicle, route) in [(unicycle, forwards), (truck(1.0), backwards)] {
        let result = Crossing::new(&Structure::default(), &banks(), WIDTH, &vehicle, &route);
        assert_eq!(result.err(), Some(SimError::InvalidVehicle));
    }
}

fn trial(members: Vec<Member>, vehicle: Vehicle, achievements: Vec<Achievement>) -> Trial {
    let challenge = Challenge {
        vehicle,
        route: ROUTE,
        goal: vec![PassRule::VehiclesCross { within: 20.0 }],
        achievements,
    };
    Trial::new(&Structure::from(members), &banks(), WIDTH, &challenge).unwrap()
}

/// How long the test takes, and how it ends.
fn whole_test(members: Vec<Member>, vehicle: &Vehicle) -> (f64, Outcome) {
    let mut trial = trial(members, vehicle.clone(), vec![]);
    let mut last = 0.0;
    while !trial.is_over() {
        last = trial.record(1).structure.frames.last().unwrap().time;
    }
    assert!(!trial.is_stuck());
    let report = trial.report();
    // It goes on for two seconds after the verdict.
    assert!((last - report.decided_at.unwrap() - 2.0).abs() < 0.05);
    (last, report.goal[0])
}

#[test]
fn a_test_ends_soon_after_the_vehicle_arrives_falls_or_stops() {
    let truck = truck(20.0);
    // About 30 m at 6 m/s, slowing down for the edge of the deck, then two seconds more.
    let (time, outcome) = whole_test(vec![deck(MaterialId::Steel, 1.0)], &truck);
    assert!(matches!(outcome, Outcome::Met { .. }));
    assert!((7.0..13.0).contains(&time), "{time}");
    let reason = |outcome| match outcome {
        Outcome::NotMet { reason, .. } => reason,
        _ => panic!("{outcome:?}"),
    };
    // Off the end of the bank.
    let (time, outcome) = whole_test(vec![], &truck);
    assert_eq!(reason(outcome), Reason::VehicleFell { vehicle: 0 });
    assert!((3.0..9.0).contains(&time), "{time}");
    // In front of a deck that it cannot get onto.
    let points = [(-13.0, 1.0, 1.0), (13.0, 1.0, 1.0)];
    let high = member(MaterialId::Steel, CurveType::Straight, &points);
    let (time, outcome) = whole_test(vec![high], &truck);
    assert_eq!(reason(outcome), Reason::VehicleStuck { vehicle: 0 });
    assert!((3.0..12.0).contains(&time), "{time}");
}

#[test]
fn a_test_ends_even_if_the_vehicle_never_gets_there() {
    let slow = Vehicle {
        speed: 0.2,
        ..truck(20.0)
    };
    let (_, outcome) = whole_test(vec![deck(MaterialId::Steel, 1.0)], &slow);
    let reason = Reason::VehicleTooLate { vehicle: 0 };
    assert_eq!(outcome, Outcome::NotMet { time: 20.0, reason });
}

#[test]
fn a_trial_scores_the_design_by_what_it_costs_and_how_it_holds() {
    let members = vec![deck(MaterialId::Timber, 0.36)];
    let cost = structure_cost(&Structure::from(members.clone()), &banks(), WIDTH).unwrap();
    let achievements = vec![
        Achievement::CostsAtMost { cost: 1.01 * cost },
        Achievement::CostsAtMost { cost: 0.99 * cost },
        Achievement::KeepsClearOfFailure { margin: 0.1 },
        Achievement::MadeOnlyOf {
            materials: vec![MaterialId::Timber],
        },
        // Timber on concrete banks is bolted to them.
        Achievement::WithoutJoints {
            joint: JointType::Bolted,
        },
        Achievement::WithoutJoints {
            joint: JointType::Merged,
        },
    ];
    let mut trial = trial(members, truck(40.0), achievements);
    while !trial.is_over() {
        trial.record(10);
    }
    let report = trial.report();
    let standings: Vec<_> = report.achievements.iter().map(|a| a.standing).collect();
    use Standing::{Earned, Missed};
    assert_eq!(standings, [Earned, Missed, Missed, Earned, Missed, Earned]);
    // Stress peaks under the truck, before it arrives.
    let too_close = report.achievements[2].since;
    assert!(too_close > 0.0 && too_close < report.decided_at.unwrap());
}

#[test]
fn a_goal_that_makes_no_sense_is_refused() {
    let challenge = Challenge {
        vehicle: truck(20.0),
        route: ROUTE,
        goal: vec![],
        achievements: vec![],
    };
    let trial = Trial::new(&Structure::default(), &banks(), WIDTH, &challenge);
    assert_eq!(trial.err(), Some(SimError::InvalidGoal));
}

#[test]
fn the_picked_road_is_the_flattest_with_few_members() {
    let steel = |curve, points: &[(f64, f64)], height: f64| {
        let points: Vec<_> = points.iter().map(|&(x, y)| (x, y, height)).collect();
        member(MaterialId::Steel, curve, &points)
    };
    use CurveType::{Smooth, Straight};
    let picked = |members: &[&Member]| -> Vec<bool> {
        let members: Vec<Member> = members.iter().map(|&m| m.clone()).collect();
        let structure = with_road(&Structure::from(members), &banks(), &ROUTE).unwrap();
        structure.members.iter().map(|m| m.road).collect()
    };
    let level = steel(Straight, &[(-13.0, 0.0), (13.0, 0.0)], 1.0);
    // One member would do, but goes up and down more.
    let arch = steel(Smooth, &[(-12.0, 0.0), (0.0, 4.0), (12.0, 0.0)], 1.0);
    let prop = steel(Straight, &[(10.0, -2.0), (3.0, 2.0)], 0.75);
    let bent = steel(Straight, &[(-11.0, -1.0), (12.0, 1.0), (6.0, -1.0)], 1.5);
    assert_eq!(picked(&[&arch, &prop, &bent]), [false, false, true]);
    let low = steel(Smooth, &[(-13.0, -2.0), (0.0, 1.0), (13.0, -2.0)], 1.0);
    assert_eq!(picked(&[&level, &low]), [true, false]);
    // A deck level with the banks, under an arch.
    let flush = steel(Straight, &[(-13.0, -0.5), (13.0, -0.5)], 1.0);
    let over = steel(Smooth, &[(-12.0, -1.0), (0.0, 1.0), (12.0, -1.0)], 1.0);
    assert_eq!(picked(&[&flush, &over]), [true, false]);
    // The patch saves a sharp dip, though that is not deep. The rest is level with the banks.
    let dip = [-13.0, -1.0, 0.0, 1.0, 13.0].map(|x| (x, if x == 0.0 { -0.7 } else { -0.5 }));
    let dip = steel(Straight, &dip, 1.0);
    let patch = steel(Straight, &[(-1.5, -0.45), (1.5, -0.45)], 1.0);
    assert_eq!(picked(&[&dip, &patch]), [true, true]);
    // Here it saves going down 2 m and up again. That is less sharp than the step at the banks.
    let valley = [
        (-13.0, 0.0),
        (-9.0, 0.0),
        (0.0, -2.0),
        (9.0, 0.0),
        (13.0, 0.0),
    ];
    let valley = steel(Straight, &valley, 1.0);
    let bridge = steel(Straight, &[(-9.0, 0.0), (9.0, 0.0)], 1.0);
    assert_eq!(picked(&[&valley, &bridge]), [true, true]);
    // The same in any order.
    let left = steel(Straight, &[(-13.0, 0.0), (0.0, 0.0)], 1.0);
    let right = steel(Straight, &[(0.0, 0.0), (13.0, 0.0)], 1.0);
    assert_eq!(picked(&[&left, &right, &level]), [false, false, true]);
    assert_eq!(picked(&[&level, &right, &left]), [true, false, false]);
    let smooth = Member {
        curve: CurveType::Smooth,
        ..level.clone()
    };
    assert_ne!(picked(&[&level, &smooth])[0], picked(&[&smooth, &level])[0]);
}

#[test]
fn the_picked_road_passes_what_ignores_it() {
    let level = deck(MaterialId::Steel, 1.0);
    let arch = [(-13.0, 0.0, 1.0), (0.0, 1.0, 1.0), (13.0, 0.0, 1.0)];
    let arch = member(MaterialId::Steel, CurveType::Smooth, &arch);
    let post = [(20.0, 0.0, 1.0), (20.0, 3.0, 1.0)];
    let post = member(MaterialId::Steel, CurveType::Straight, &post);
    let picked = |joint| -> Vec<bool> {
        let structure = Structure {
            members: vec![post.clone(), level.clone(), arch.clone()],
            joints: vec![JointSetting {
                between: [PartId::Member(1), PartId::Member(2)],
                near: Point { x: 0.0, y: 0.5 },
                joint,
            }],
            ..Structure::default()
        };
        let structure = with_road(&structure, &banks(), &ROUTE).unwrap();
        structure.members.iter().map(|m| m.road).collect()
    };
    // A low arch along the deck is about as flat as passing through it.
    assert_eq!(picked(JointType::Merged), [false, false, true]);
    assert_eq!(picked(JointType::Separate), [false, true, false]);
}

#[test]
fn what_takes_the_place_of_the_deck_is_picked_too() {
    let post = [(0.0, -8.0, 2.0), (0.0, 0.7, 2.0)];
    let post = member(MaterialId::Steel, CurveType::Straight, &post);
    let picked = |joint| -> Vec<bool> {
        let structure = Structure {
            members: vec![deck(MaterialId::Steel, 1.0), post.clone()],
            joints: vec![JointSetting {
                between: [PartId::Member(0), PartId::Member(1)],
                near: Point { x: 0.0, y: 0.0 },
                joint,
            }],
            ..Structure::default()
        };
        let structure = with_road(&structure, &banks(), &ROUTE).unwrap();
        structure.members.iter().map(|m| m.road).collect()
    };
    assert_eq!(picked(JointType::Merged), [true, false]);
    let kept = Some(PartId::Member(1));
    assert_eq!(picked(JointType::Slide { kept }), [true, true]);
}

#[test]
fn a_road_that_breaks_keeps_its_surface() {
    let recording = record(vec![deck(MaterialId::Timber, 0.2)], &truck(60.0), 6.0);
    let meshes = &recording.structure.meshes;
    assert!(meshes.len() > 1, "nothing broke");
    for mesh in meshes {
        assert_eq!(mesh.road.len(), meshes[0].road.len());
        // From left to right or back, 26 m in all.
        let length: f64 = (mesh.road.iter())
            .map(|&[a, b]| (mesh.nodes[a][0] - mesh.nodes[b][0]).abs())
            .sum();
        assert!((length - 26.0).abs() < 0.01, "{length}");
    }
}

#[test]
fn small_steps_get_ramps_and_high_ones_do_not() {
    let ramps = |members| ramps(&Structure::from(members), &banks(), &ROUTE).unwrap();
    // The deck starts 13 m out, half a metre above the banks. The ramp takes 2 m for that, and 1 m
    // more to bend.
    let found = ramps(vec![deck(MaterialId::Steel, 1.0)]);
    for side in [-1.0, 1.0] {
        let mut ends: Vec<(f64, f64)> = (found.iter())
            .flat_map(|piece| [0, 1].map(|end| (side * piece.foot[end][0], piece.rise[end])))
            .filter(|(out, _)| *out > 0.0)
            .collect();
        ends.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (expected, end) in [((13.0, 0.5), ends[0]), ((16.0, 0.0), ends[ends.len() - 1])] {
            assert!((end.0 - expected.0).abs() < 0.11, "{end:?}");
            assert!((end.1 - expected.1).abs() < 0.01, "{end:?}");
        }
    }
    assert!(
        found
            .iter()
            .all(|p| p.foot.iter().all(|foot| foot[1].abs() < 1e-9))
    );
    let level = [(-13.0, -0.5, 1.0), (13.0, -0.5, 1.0)];
    let level = member(MaterialId::Steel, CurveType::Straight, &level);
    assert_eq!(ramps(vec![level]), []);
    assert_eq!(ramps(vec![deck(MaterialId::Steel, 2.5)]), []);
    assert_eq!(ramps(vec![]), []);
}

#[test]
fn a_ramp_takes_the_jolt_out_of_a_step() {
    let vehicle = truck(20.0);
    // Without ramps it would slow down to half its speed. Two decks on each other, the upper one shorter, so that one ramp lies on the lower.
    let upper = [(-5.0, 0.75, 1.0), (5.0, 0.75, 1.0)];
    let upper = road(member(MaterialId::Steel, CurveType::Straight, &upper));
    let recording = record(
        vec![road(deck(MaterialId::Steel, 1.0)), upper],
        &vehicle,
        14.0,
    );
    for state in &recording.vehicle {
        if state.driving == Driving::Crossing {
            assert!(state.velocity[0] > 0.9 * vehicle.speed, "{state:?}");
        }
    }
    // A wheel on the ramp presses on the deck that it lies on.
    let on_ramp = (recording.vehicle.iter())
        .flat_map(|state| &state.wheels)
        .filter(|w| (-7.5..-5.6).contains(&w.bottom[0]) && w.pressing > 0.0);
    assert!(on_ramp.clone().count() > 5);
    for wheel in on_ramp {
        assert!((0.6..1.3).contains(&wheel.bottom[1]), "{wheel:?}");
        assert!(wheel.on_structure[1] < 0.0, "{wheel:?}");
    }
    let highest = (recording.vehicle.iter()).fold(0.0f64, |most, s| most.max(s.position[1]));
    assert!((highest - 1.25 - 1.4).abs() < 0.1, "{highest}");
    assert_eq!(recording.vehicle.last().unwrap().driving, Driving::Arrived);
}

#[test]
fn the_truck_drives_on_the_ramps_that_are_drawn() {
    let steel =
        |points: &[(f64, f64, f64)]| road(member(MaterialId::Steel, CurveType::Straight, points));
    let designs = [
        // One deck on the other, a step that is as high as they can be, and one that sags.
        vec![
            deck(MaterialId::Steel, 1.0),
            steel(&[(-5.0, 0.9, 1.0), (5.0, 0.9, 1.0)]),
        ],
        vec![steel(&[(-13.0, 0.0, 2.19), (13.0, 0.0, 2.19)])],
        vec![steel(&[(-10.0, 0.5, 0.6), (15.0, 0.0, 0.6)])],
        // Past the ends of the route.
        vec![steel(&[(-16.0, 0.0, 1.0), (16.0, 0.0, 1.0)])],
    ];
    for mut members in designs {
        members[0].road = true;
        let ramps = ramps(&Structure::from(members.clone()), &banks(), &ROUTE).unwrap();
        assert!(!ramps.is_empty());
        let recording = record(members, &three_axles(), 14.0);
        let mut seen = 0;
        for wheel in recording.vehicle.iter().flat_map(|state| &state.wheels) {
            let [x, y] = [0, 1].map(|c| wheel.bottom[c] - wheel.shift[c]);
            // One frame after a bump it can still be on its way up.
            for piece in &ramps {
                let [[from, foot], [to, _]] = piece.foot;
                if wheel.pressing > 0.0 && (from..to).contains(&x) && piece.rise[0] > 0.1 {
                    seen += 1;
                    assert!(
                        (y - foot - piece.rise[0]).abs() < 0.06,
                        "{wheel:?} {piece:?}"
                    );
                }
            }
        }
        assert!(seen > 20, "{seen}");
    }
}

#[test]
fn only_road_gets_ramps() {
    let step = [(-3.0, 0.8, 1.0), (3.0, 0.8, 1.0)];
    let step = member(MaterialId::Steel, CurveType::Straight, &step);
    let on_top = |step| -> bool {
        let level = [(-13.0, -0.5, 1.0), (13.0, -0.5, 1.0)];
        let level = road(member(MaterialId::Steel, CurveType::Straight, &level));
        let structure = Structure::from(vec![level, step]);
        !ramps(&structure, &banks(), &ROUTE).unwrap().is_empty()
    };
    assert!(!on_top(step.clone()));
    let low = [(-3.0, 0.0, 1.0), (3.0, 0.0, 1.0)];
    let low = member(MaterialId::Steel, CurveType::Straight, &low);
    assert!(!on_top(low.clone()));
    // It hides the deck where it is road, so the way goes over it.
    assert!(on_top(road(low)));
}
