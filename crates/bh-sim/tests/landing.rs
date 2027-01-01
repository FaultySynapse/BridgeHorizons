//! Tests of what becomes of pieces that fall onto the ground.

use bh_fea::Vec2;
use bh_model::{
    Anchor, Axle, CurveType, MaterialId, Member, Placement, Point, Route, Site, Station, Structure,
    Vehicle,
};
use bh_sim::{Crossing, Driving, OwnWeightOnly, TestRun};

const WIDTH: f64 = 4.0;
/// How far anything may be in the ground, in metres, at any moment after it has fallen.
const SUNK: f64 = 0.1;

fn straight(material: MaterialId, points: &[(f64, f64, f64)]) -> Member {
    Member {
        road: false,
        placement: Placement::default(),
        material,
        curve: CurveType::Straight,
        stations: (points.iter())
            .map(|&(x, y, height)| Station {
                position: Point { x, y },
                height,
            })
            .collect(),
    }
}

/// Ground with a level top at `top` that is 4 m deep.
fn block(from: f64, to: f64, top: f64) -> Anchor {
    let y = top - 2.0;
    Anchor {
        body: straight(MaterialId::Concrete, &[(from, y, 4.0), (to, y, 4.0)]),
        goes_on: None,
    }
}

/// Two banks with a 20 m gap between them.
fn gap(floor: Option<f64>) -> Site {
    Site {
        anchors: vec![block(-16.0, -10.0, 0.0), block(10.0, 16.0, 0.0)],
        floor,
        ..Site::default()
    }
}

fn start(members: Vec<Member>, site: &Site) -> TestRun {
    TestRun::new(&Structure::from(members), site, WIDTH).unwrap()
}

/// Where every node is now.
fn places(run: &TestRun) -> Vec<Vec2> {
    let structure = run.structure();
    (structure.model().mesh.nodes.iter())
        .zip(structure.displacements())
        .map(|(built, moved)| [built[0] + moved[0], built[1] + moved[1]])
        .collect()
}

fn lowest(run: &TestRun) -> f64 {
    (places(run).iter())
        .map(|p| p[1])
        .fold(f64::INFINITY, f64::min)
}

fn fastest(run: &TestRun) -> f64 {
    (run.structure().velocities().iter())
        .map(|v| v[0].hypot(v[1]))
        .fold(0.0, f64::max)
}

#[test]
fn a_bridge_that_breaks_comes_to_lie_at_the_bottom_of_the_gap() {
    let beam = || straight(MaterialId::Concrete, &[(-13.0, 0.0, 0.5), (13.0, 0.0, 0.5)]);
    let mut run = start(vec![beam()], &gap(Some(-7.0)));
    for _ in 0..90 {
        run.record(1, &mut OwnWeightOnly);
        assert!(lowest(&run) > -7.0 - SUNK, "{}", lowest(&run));
    }
    assert!(!run.is_stuck());
    assert!(lowest(&run) < -6.9 && fastest(&run) < 0.05);
    // Without a floor nothing catches it, as if there was no land at all.
    let mut run = start(vec![beam()], &gap(None));
    run.record(90, &mut OwnWeightOnly);
    assert!(lowest(&run) < -20.0);
}

#[test]
fn a_piece_lands_on_ground_that_can_be_built_on() {
    let site = Site {
        anchors: vec![block(-10.0, 10.0, 0.0)],
        floor: Some(-4.0),
        ..Site::default()
    };
    // It comes down on one end first, and then on the other.
    let timber = straight(MaterialId::Timber, &[(-3.0, 2.0, 0.4), (3.0, 4.0, 0.4)]);
    let mut run = start(vec![timber], &site);
    run.record(90, &mut OwnWeightOnly);
    let count = run.structure().model().mesh.nodes.len();
    let of_ground = places(&start(vec![], &site)).len();
    // Members come first.
    let piece = &places(&run)[..count - of_ground];
    let (low, high) = (piece.iter().map(|p| p[1])).fold((f64::MAX, f64::MIN), |(low, high), y| {
        (low.min(y), high.max(y))
    });
    assert!(low > -SUNK && high < 0.5, "from {low} to {high}");
    assert!(fastest(&run) < 0.05);
}

#[test]
fn a_piece_does_not_get_into_the_side_of_a_bank() {
    // It tips over the edge of the left bank, and slides down between the two.
    let site = Site {
        anchors: vec![block(-16.0, 0.0, 0.0), block(4.0, 16.0, 0.0)],
        floor: Some(-8.0),
        ..Site::default()
    };
    let plank = straight(MaterialId::Timber, &[(-2.0, 1.0, 0.3), (5.0, 3.5, 0.3)]);
    let members = start(vec![plank.clone()], &site);
    let ground = places(&start(vec![], &site)).len();
    let count = places(&members).len() - ground;
    let mut run = start(vec![plank], &site);
    for _ in 0..120 {
        run.record(1, &mut OwnWeightOnly);
        for p in &places(&run)[..count] {
            let is_left = p[1] < -SUNK && p[0] < -SUNK;
            let is_right = p[1] < -SUNK && p[0] > 4.0 + SUNK;
            assert!(!is_left && !is_right, "{p:?}");
        }
    }
}

#[test]
fn a_piece_that_has_landed_does_not_shatter() {
    // From high up, and onto one end first.
    let beam = straight(MaterialId::Concrete, &[(-5.0, 0.0, 0.3), (5.0, 1.0, 0.3)]);
    let mut run = start(vec![beam], &gap(Some(-15.0)));
    let mut breaks = 0;
    for _ in 0..90 {
        breaks += run.record(1, &mut OwnWeightOnly).meshes.len();
    }
    // The first mesh, and at most one for the moment of landing.
    assert!(breaks <= 2, "{breaks}");
    assert!(lowest(&run) < -14.9 && fastest(&run) < 0.05);
}

/// How far to the right a block of timber on a slope has come after 2 s.
fn slides_by(slope: f64) -> f64 {
    let ground = straight(
        MaterialId::Concrete,
        &[(-20.0, 20.0 * slope, 4.0), (20.0, -20.0 * slope, 4.0)],
    );
    let site = Site {
        anchors: vec![Anchor {
            body: ground,
            goes_on: None,
        }],
        floor: Some(-50.0),
        ..Site::default()
    };
    // Its lower side is half a metre above the ground and parallel to it.
    let y = 2.0 * slope.hypot(1.0) + 0.8;
    let plank = straight(
        MaterialId::Timber,
        &[(-1.0, y + slope, 0.4), (1.0, y - slope, 0.4)],
    );
    let mut run = start(vec![plank], &site);
    run.record(60, &mut OwnWeightOnly);
    run.structure().displacements()[0][0]
}

#[test]
fn a_piece_stays_on_a_gentle_slope_and_slides_down_a_steep_one() {
    let (gentle, steep) = (slides_by(0.5), slides_by(2.0));
    assert!(gentle.abs() < 0.3, "{gentle}");
    assert!(steep > 2.0, "{steep}");
}

#[test]
fn what_still_hangs_on_a_bank_lands_on_the_floor() {
    // Its left end is held fast in the bank, and it bends down a long way. The banks reach down to -4.
    let strip = straight(MaterialId::Steel, &[(-15.0, -1.0, 0.1), (5.0, -1.0, 0.1)]);
    let lowest_with = |floor| {
        let mut run = start(vec![strip.clone()], &gap(floor));
        (0..40).fold(f64::INFINITY, |low, _| {
            run.record(1, &mut OwnWeightOnly);
            low.min(lowest(&run))
        })
    };
    assert!(lowest_with(None) < -4.6, "{}", lowest_with(None));
    assert!(lowest_with(Some(-4.2)) > -4.2 - SUNK);
}

#[test]
fn what_falls_from_just_above_the_ground_stays_on_it() {
    for above in [0.05, 0.3] {
        let plank = straight(
            MaterialId::Timber,
            &[(-14.0, above + 0.1, 0.2), (-12.0, above + 0.1, 0.2)],
        );
        let mut run = start(vec![plank], &gap(Some(-7.0)));
        run.record(60, &mut OwnWeightOnly);
        // At most about half a metre deep.
        let highest = run.structure().displacements()[0][1];
        assert!(highest > -0.9, "{above}: {highest}");
    }
}

#[test]
fn a_structure_that_stands_is_not_changed_by_what_is_below() {
    // Just above the floor.
    let beam = || straight(MaterialId::Steel, &[(-13.0, 0.0, 1.0), (13.0, 0.0, 1.0)]);
    let ends = [None, Some(-0.505)].map(|floor| {
        let mut run = start(vec![beam()], &gap(floor));
        run.record(30, &mut OwnWeightOnly);
        places(&run)
    });
    assert_eq!(ends[0], ends[1]);
}

#[test]
fn what_is_built_into_the_ground_stays_there_when_something_falls() {
    let post = straight(MaterialId::Steel, &[(-13.0, -3.0, 0.5), (-13.0, 3.0, 0.5)]);
    let loose = straight(MaterialId::Timber, &[(-3.0, 0.0, 0.3), (3.0, 0.0, 0.3)]);
    let mut run = start(vec![post, loose], &gap(Some(-7.0)));
    let before = places(&run);
    run.record(90, &mut OwnWeightOnly);
    let moved = (before.iter().zip(places(&run)))
        .filter(|(a, _)| a[0] < -12.0)
        .map(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1]))
        .fold(0.0, f64::max);
    assert!(moved < 1e-4, "{moved}");
}

/// Drives a vehicle with this much on each of its two axles over a deck. Tells how far it gets within
/// 10 s, and how high it is then.
fn drives_over(deck: Member, kilograms: f64, floor: f64) -> (Driving, f64) {
    let axle = |position| Axle {
        position,
        mass: kilograms,
    };
    let vehicle = Vehicle {
        axles: vec![axle(0.0), axle(2.6)],
        centre_height: 0.6,
        speed: 5.0,
    };
    let route = Route {
        from: Point { x: -15.0, y: 0.0 },
        to: Point { x: 15.0, y: 0.0 },
    };
    let (structure, site) = (Structure::from(vec![deck]), gap(Some(floor)));
    let mut crossing = Crossing::new(&structure, &site, 1.0, &vehicle, &route).unwrap();
    crossing.record(300);
    (crossing.vehicle().driving, crossing.vehicle().position[1])
}

/// PLACEHOLDER (#295): whether that should count as a pass.
#[test]
fn a_vehicle_that_drives_over_a_wreck_does_not_arrive() {
    let level = |material, height| straight(material, &[(-13.0, 0.0, height), (13.0, 0.0, height)]);
    // One breaks by itself, the next bends down to the floor, and the last is as deep as a truss and
    // touches neither bank. Side by side, because each takes long.
    let short = straight(MaterialId::Timber, &[(-9.8, -1.0, 2.0), (9.8, -1.0, 2.0)]);
    let check = |deck: Member, kilograms: f64, floor: f64| {
        let (driving, height) = drives_over(deck, kilograms, floor);
        assert_eq!(driving, Driving::Fallen);
        // It went on to the other bank all the same.
        assert!(height > 0.0, "{height}");
    };
    std::thread::scope(|scope| {
        scope.spawn(|| check(level(MaterialId::Concrete, 0.5), 2250.0, -0.9));
        scope.spawn(|| check(level(MaterialId::Steel, 0.15), 15e3, -3.0));
        scope.spawn(|| check(short, 2250.0, -2.5));
    });
}

/// A vehicle with this much on each axle, and its centre this high.
fn vehicle(axles: &[f64], kilograms: f64, centre_height: f64, speed: f64) -> Vehicle {
    Vehicle {
        axles: (axles.iter())
            .map(|&position| Axle {
                position,
                mass: kilograms,
            })
            .collect(),
        centre_height,
        speed,
    }
}

#[test]
fn a_vehicle_that_falls_comes_to_lie_on_the_ground() {
    let route = Route {
        from: Point { x: -15.0, y: 0.0 },
        to: Point { x: 15.0, y: 0.0 },
    };
    let car = || vehicle(&[0.0, 2.6], 750.0, 0.6, 5.0);
    let truck = || vehicle(&[0.0, 3.8, 5.1], 8e3, 1.4, 4.0);
    let long_truck = || vehicle(&[0.0, 1.5, 3.0, 6.0, 7.5, 9.0], 1e4, 1.6, 3.0);
    let weak = straight(MaterialId::Timber, &[(-13.0, 0.0, 0.15), (13.0, 0.0, 0.15)]);
    // All but the last drive off the bank.
    for (vehicle, members, floor) in [
        (car(), vec![], -6.5),
        (car(), vec![], -30.0),
        (truck(), vec![], -6.5),
        (truck(), vec![], -30.0),
        // It stays with its rear on the bank.
        (long_truck(), vec![], -2.0),
        (long_truck(), vec![], -30.0),
        (car(), vec![weak], -6.5),
    ] {
        let case = format!("{} axles, {floor}", vehicle.axles.len());
        let structure = Structure::from(members);
        let site = gap(Some(floor));
        let mut crossing = Crossing::new(&structure, &site, 1.0, &vehicle, &route).unwrap();
        for state in crossing.record(300).vehicle {
            let wheels = state.wheels.iter().map(|wheel| wheel.bottom[1]);
            let lowest = wheels.fold(state.position[1], f64::min);
            // From 30 m up it digs in.
            assert!(lowest > floor - 3.0 * SUNK, "{case}: {state:?}");
        }
        let end = crossing.vehicle();
        assert_eq!(end.driving, Driving::Fallen, "{case}");
        assert!(end.velocity[1].abs() < 0.05, "{case}: {end:?}");
    }
}

#[test]
fn a_gap_that_a_vehicle_gets_over_is_no_different_with_a_floor_below() {
    // Its front wheel hangs over the gap for longer than a hop.
    let truck = vehicle(&[0.0, 1.5, 3.0, 6.0, 7.5, 9.0], 1e4, 1.6, 3.0);
    let route = Route {
        from: Point { x: -15.0, y: 0.0 },
        to: Point { x: 15.0, y: 0.0 },
    };
    let halves = [[-15.0, -6.5], [-5.0, 15.0]].map(|[from, to]| {
        let ends = [(from, 0.0, 1.5), (to, 0.0, 1.5)];
        straight(MaterialId::Steel, &ends)
    });
    let [without, with] = [None, Some(-2.0)].map(|floor| {
        let structure = Structure::from(halves.to_vec());
        let mut crossing = Crossing::new(&structure, &gap(floor), 4.0, &truck, &route).unwrap();
        crossing.record(600).vehicle
    });
    assert_eq!(without.last().unwrap().driving, Driving::Arrived);
    assert!(without == with);
}
