//! Bridges that stand on soil, which slides under what is too heavy for it.

use bh_fea::{MaterialPoint, Motion, Vec2};
use bh_model::{
    Anchor, Axle, CurveType, End, JointType, MaterialId, Member, Placement, Point, Route, Site,
    Station, Structure, Vehicle,
};
use bh_sim::{Analysis, Crossing, Driving, Force, LoadCase, OwnWeightOnly, TestRun};

const WIDTH: f64 = 4.0;

fn straight(material: MaterialId, points: [(f64, f64); 2], height: f64) -> Member {
    let stations = points.map(|(x, y)| Station {
        position: Point { x, y },
        height,
    });
    Member {
        road: false,
        placement: Placement::default(),
        material,
        curve: CurveType::Straight,
        stations: stations.into(),
    }
}

/// Soil 4 m deep, with its top at y = 0.
fn soil(from: f64, to: f64, goes_on: Option<End>) -> Anchor {
    Anchor {
        body: straight(MaterialId::Soil, [(from, -2.0), (to, -2.0)], 4.0),
        goes_on,
    }
}

/// Two banks with a 20 m gap between them.
fn banks() -> Site {
    Site {
        anchors: vec![
            soil(-18.0, -10.0, Some(End::Start)),
            soil(10.0, 18.0, Some(End::End)),
        ],
        ..Site::default()
    }
}

/// A timber deck that rests on this much of each bank.
fn deck(rests_on: f64) -> Member {
    let end = 10.0 + rests_on;
    straight(MaterialId::Timber, [(-end, 0.0), (end, 0.0)], 1.0)
}

/// A force that comes on over a second.
struct Press {
    at: MaterialPoint,
    newtons: f64,
}

impl LoadCase for Press {
    fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
        let newtons = [0.0, -self.newtons * time.min(1.0)];
        vec![Force {
            at: self.at,
            newtons,
        }]
    }
}

fn point(run: &TestRun, at: [f64; 2]) -> MaterialPoint {
    let mesh = &run.structure().model().mesh;
    (0..mesh.elements.len())
        .find_map(|element| {
            let local = mesh.locate(element, at)?;
            Some(MaterialPoint { element, local })
        })
        .expect("something there")
}

/// How far a place sinks within two seconds of a press on another.
fn sinks(members: Vec<Member>, site: &Site, newtons: f64, press: [f64; 2], look: [f64; 2]) -> f64 {
    let mut run = TestRun::new(&Structure::from(members), site, WIDTH).unwrap();
    let look = point(&run, look);
    let before = run.structure().displacement_at(look)[1];
    let mut load = Press {
        at: point(&run, press),
        newtons,
    };
    run.record(60, &mut load);
    assert!(!run.is_stuck());
    before - run.structure().displacement_at(look)[1]
}

#[test]
fn a_block_on_level_soil_sinks_past_prandtls_load() {
    // 2 + π times the strength on its foot, 2 m wide. It is let in by 0.1 m, and held at its sides over
    // that, which adds a few percent. The ends of the soil are far enough away not to matter: at 6 m they
    // already take a fifth of the load off.
    let site = Site {
        anchors: vec![soil(-14.0, 14.0, None)],
        ..Site::default()
    };
    let strength = MaterialId::Soil.properties().slides_at.unwrap();
    let expected = (2.0 + std::f64::consts::PI) * strength * 2.0 * WIDTH;
    let block = || straight(MaterialId::Timber, [(-1.0, 0.4), (1.0, 0.4)], 1.0);
    let at = [0.01, 0.89];
    let [holds, gives] =
        [0.9, 1.3].map(|share| sinks(vec![block()], &site, share * expected, at, at));
    assert!(holds < 0.04, "{holds}");
    assert!(gives > 0.12, "{gives}");
}

#[test]
fn a_deck_holds_better_on_more_soil_and_on_piles() {
    let sinks = |members| sinks(members, &banks(), 8e5, [0.01, 0.49], [-10.2, 0.49]);
    let pile = |x: f64| straight(MaterialId::Timber, [(x, 0.0), (x, -3.2)], 0.6);
    let short = sinks(vec![deck(1.0)]);
    let long = sinks(vec![deck(4.0)]);
    let on_piles = sinks(vec![deck(2.0), pile(-11.0), pile(11.0)]);
    assert!(short > 0.3, "{short}");
    assert!(long < 0.06, "{long}");
    assert!(on_piles < 0.5 * long, "{on_piles}");
}

#[test]
fn piles_in_soil_that_shakes_need_few_new_factorisations() {
    // Points along the piles come off the soil and back all the time.
    let pile = |x: f64| straight(MaterialId::Timber, [(x, 0.0), (x, -3.0)], 0.5);
    let structure = Structure::from(vec![deck(2.0), pile(-11.0), pile(11.0)]);
    let mut run = TestRun::new(&structure, &banks(), WIDTH).unwrap();
    let mut load = Press {
        at: point(&run, [0.01, 0.49]),
        newtons: 8e5,
    };
    let before = run.structure().work().factorisations;
    run.record(60, &mut load);
    let made = run.structure().work().factorisations - before;
    assert!(made < 25, "{made}");
}

#[test]
fn soil_carries_all_of_the_weight_and_moves_little_under_it() {
    let structure = Structure::from(vec![deck(2.0)]);
    let still = Analysis::new(&structure, &banks(), WIDTH)
        .unwrap()
        .under_own_weight();
    let mut run = TestRun::new(&structure, &banks(), WIDTH).unwrap();
    let recording = run.record(30, &mut OwnWeightOnly);
    let moving = &recording.frames.last().unwrap().result;
    for result in [&still, moving] {
        let up: f64 = result.ground.iter().map(|force| force.newtons[1]).sum();
        let weight: f64 = result.weights.iter().map(|force| force.newtons[1]).sum();
        assert!((up / weight + 1.0).abs() < 0.01, "{up} {weight}");
        assert_eq!(result.ground.len(), 2);
    }
}

fn level(material: MaterialId, height: f64, end: f64) -> Member {
    straight(material, [(-end, 0.0), (end, 0.0)], height)
}

/// Drives a van of 4.5 tonnes over a beam, and tells whether it got across and where everything is at the end.
fn cross(members: Vec<Member>, floor: Option<f64>) -> (bool, Vec<Vec2>) {
    let site = Site { floor, ..banks() };
    let axle = |position, mass| Axle { position, mass };
    let van = Vehicle {
        axles: vec![axle(0.0, 2250.0), axle(2.6, 2250.0)],
        centre_height: 0.6,
        speed: 5.0,
    };
    let route = Route {
        from: Point { x: -18.0, y: 0.0 },
        to: Point { x: 18.0, y: 0.0 },
    };
    let mut crossing = Crossing::new(&Structure::from(members), &site, 1.0, &van, &route).unwrap();
    for _ in 0..300 {
        crossing.record(1);
        // It has fallen.
        if crossing.vehicle().wheels[0].bottom[1] < -3.0 {
            break;
        }
    }
    let has_arrived = crossing.vehicle().driving == Driving::Arrived;
    (has_arrived, crossing.structure().displacements().to_vec())
}

#[test]
fn the_floor_makes_no_difference_to_a_deck_that_sinks_into_soft_banks() {
    for (material, height, end) in [
        (MaterialId::Steel, 0.15, 10.3),
        (MaterialId::Timber, 0.4, 10.3),
    ] {
        let deck = || vec![level(material, height, end)];
        // Side by side, because each takes long.
        let (without, with) = std::thread::scope(|scope| {
            let without = scope.spawn(|| cross(deck(), None));
            let with = cross(deck(), Some(-6.5));
            (without.join().unwrap(), with)
        });
        assert!(without.0 && without == with, "{material:?}");
        // Far enough to count as falling, if it did not rest on anything.
        let moved = without.1.iter().map(|u| u[0].hypot(u[1]));
        assert!(moved.fold(0.0, f64::max) > 0.3, "{material:?}");
    }
}

#[test]
fn a_deck_that_is_too_thin_for_soft_banks_fails_with_a_floor_below_as_well() {
    assert!(!cross(vec![level(MaterialId::Steel, 0.1, 11.0)], Some(-6.5)).0);
}

#[test]
fn a_vehicle_gets_past_debris_beside_a_deck_that_stands() {
    let plank = straight(MaterialId::Timber, [(-11.1, 1.5), (-10.1, 1.5)], 0.2);
    let deck = level(MaterialId::Steel, 0.15, 11.0);
    assert!(cross(vec![deck, plank], Some(-6.5)).0);
}

#[test]
fn soil_that_goes_on_is_held_where_it_does_only() {
    for (goes_on, held) in [
        (None, None),
        (Some(End::Start), Some(-6.0)),
        (Some(End::End), Some(6.0)),
        (Some(End::Both), Some(6.0)),
    ] {
        let site = Site {
            anchors: vec![soil(-6.0, 6.0, goes_on)],
            ..Site::default()
        };
        let block = straight(MaterialId::Timber, [(-1.0, 0.4), (1.0, 0.4)], 1.0);
        let pin = |x: f64| Member {
            curve: CurveType::Circle,
            stations: vec![Station {
                position: Point { x, y: -2.0 },
                height: 1.0,
            }],
            ..block.clone()
        };
        // Soil makes room for a pin with small elements of its own.
        for pins in [vec![], vec![pin(0.0)], vec![pin(-4.8), pin(4.8)]] {
            let mut members = vec![block.clone()];
            members.extend(pins);
            let run = TestRun::new(&Structure::from(members), &site, WIDTH).unwrap();
            let model = run.structure().model();
            let at_sides: Vec<f64> = (model.supports.iter())
                .map(|&(node, _)| model.mesh.nodes[node])
                .filter(|node| node[1] > -3.99)
                .map(|node| node[0])
                .collect();
            assert_eq!(at_sides.is_empty(), held.is_none(), "{goes_on:?}");
            for &x in &at_sides {
                let x = if goes_on == Some(End::Both) {
                    x.abs()
                } else {
                    x
                };
                assert!((x - held.unwrap()).abs() < 1e-9, "{goes_on:?} {x}");
            }
            let is_held = |side: f64| at_sides.iter().any(|x| x * side > 0.0);
            assert_eq!(
                goes_on == Some(End::Both),
                is_held(-1.0) && is_held(1.0),
                "{goes_on:?}"
            );
        }
    }
}

#[test]
fn a_recording_shows_where_soil_moves_and_slides() {
    let structure = Structure::from(vec![deck(1.0)]);
    let still = Analysis::new(&structure, &banks(), WIDTH).unwrap();
    let mut run = TestRun::new(&structure, &banks(), WIDTH).unwrap();
    let mut load = Press {
        at: point(&run, [0.01, 0.49]),
        newtons: 8e5,
    };
    let recording = run.record(60, &mut load);
    let soil = &recording.meshes[0].soil;
    assert_eq!(soil, &still.mesh().soil);
    assert!(soil.nodes.iter().all(|[x, y]| x.abs() >= 9.9 && *y <= 0.0));
    let most = soil.triangles.iter().flatten().max();
    assert_eq!(most, Some(&(soil.nodes.len() - 1)));

    let states = |frame: usize| &recording.frames[frame].result.soil;
    let most_slid = |frame: usize| {
        states(frame)
            .iter()
            .fold(0.0, |most: f64, s| most.max(s.slid))
    };
    assert_eq!(states(0).len(), soil.nodes.len());
    assert!(most_slid(0) < 0.01, "{}", most_slid(0));
    assert!(most_slid(60) > 0.2, "{}", most_slid(60));
    // It slides at the edge, under the deck, and not at the back.
    for (node, state) in soil.nodes.iter().zip(states(60)) {
        if node[0].abs() > 16.0 {
            assert!(state.slid < 0.01 && state.displacement[1].abs() < 0.05);
        }
    }
    // Some of it slides, and takes what it can. None takes more than what sliding has added.
    let used = |state: &bh_sim::SoilState| state.stress.worst();
    for state in states(60) {
        assert!(used(state) < 1.05 + 5.0 * state.slid, "{state:?}");
    }
    assert!(states(60).iter().any(|state| used(state) >= 1.0));
    let at_rest = still.under_own_weight().soil;
    // Under the edge of the deck the still picture is close to sliding, and at the back it is not.
    let most_used = |far: bool| {
        let nodes = soil.nodes.iter().zip(&at_rest);
        (nodes.filter(|([x, _], _)| (x.abs() > 16.0) == far))
            .fold(0.0, |most: f64, (_, state)| most.max(used(state)))
    };
    assert!(most_used(false) > 2.0 * most_used(true));
    assert!(at_rest.iter().all(|state| state.slid == 0.0));
}

/// Ground between two levels, with upright ends.
fn layer(material: MaterialId, [from, to]: [f64; 2], [top, bottom]: [f64; 2]) -> Anchor {
    let soft = material.properties().slides_at.is_some();
    let middle = f64::midpoint(top, bottom);
    let points = [(from, middle), (to, middle)];
    Anchor {
        body: Member {
            curve: CurveType::Layer,
            ..straight(material, points, top - bottom)
        },
        goes_on: soft.then_some(End::Both),
    }
}

/// Mud 5 m deep, on rock.
fn mud_on_rock() -> Site {
    Site {
        anchors: vec![
            layer(MaterialId::Silt, [-20.0, 20.0], [0.0, -5.0]),
            layer(MaterialId::Rock, [-20.0, 20.0], [-5.0, -8.0]),
        ],
        ..Site::default()
    }
}

#[test]
fn soft_mud_can_be_reinforced_with_a_wide_foot_or_piles_to_the_rock_below() {
    let post = |foot: f64| straight(MaterialId::Timber, [(0.0, foot), (0.0, 4.0)], 0.8);
    let slab = straight(MaterialId::Concrete, [(-5.0, 0.0), (5.0, 0.0)], 1.0);
    let sinks = |members| sinks(members, &mud_on_rock(), 6e5, [0.01, 3.9], [0.01, 3.9]);
    let [alone, on_slab, on_rock] =
        [vec![post(-1.0)], vec![post(-0.4), slab], vec![post(-6.0)]].map(sinks);
    assert!(alone > 0.5, "{alone}");
    assert!(on_slab < 0.2 * alone, "{on_slab}");
    assert!(on_rock < 0.01, "{on_rock}");
}

#[test]
fn rock_takes_bolts_and_mud_does_not() {
    let pile = straight(MaterialId::Timber, [(0.0, -6.0), (0.0, 4.0)], 0.8);
    let joints = bh_model::joints(&Structure::from(vec![pile]), &mud_on_rock()).unwrap();
    let types: Vec<JointType> = joints.iter().map(|joint| joint.joint).collect();
    assert_eq!(types, [JointType::Glued { kept: None }, JointType::Bolted]);
}

/// Pushes to and fro, twice a second.
struct Shake {
    at: MaterialPoint,
    newtons: f64,
}

impl LoadCase for Shake {
    fn forces(&mut self, _: &Motion, time: f64) -> Vec<Force> {
        let push = self.newtons * (4.0 * std::f64::consts::PI * time).sin();
        vec![Force {
            at: self.at,
            newtons: [push, -self.newtons],
        }]
    }
}

#[test]
fn a_shaking_pile_that_is_bolted_to_rock_needs_no_new_factorisation_for_most_steps() {
    // Points of its seat press and come off all the time, but the bolts keep it from hitting the rock.
    let pile = straight(MaterialId::Timber, [(0.0, -7.0), (0.0, 6.0)], 0.6);
    let mut run = TestRun::new(&Structure::from(vec![pile]), &mud_on_rock(), WIDTH).unwrap();
    let mut load = Shake {
        at: point(&run, [0.01, 5.9]),
        newtons: 1e5,
    };
    let before = run.structure().work().factorisations;
    run.record(60, &mut load);
    let made = run.structure().work().factorisations - before;
    let steps = run.structure().work().steps;
    assert!(3 * made < 2 * steps, "{made} in {steps}");
}

#[test]
fn long_ground_is_only_fine_where_something_stands() {
    let elements = |to: f64| {
        let site = Site {
            anchors: vec![layer(MaterialId::Silt, [-10.0, to], [0.0, -5.0])],
            ..Site::default()
        };
        let post = straight(MaterialId::Timber, [(0.0, -1.0), (0.0, 4.0)], 0.8);
        let run = TestRun::new(&Structure::from(vec![post]), &site, WIDTH).unwrap();
        run.structure().model().mesh.elements.len()
    };
    let (short, long) = (elements(10.0), elements(110.0));
    assert!(long < 2 * short + 100, "{short} {long}");
}
