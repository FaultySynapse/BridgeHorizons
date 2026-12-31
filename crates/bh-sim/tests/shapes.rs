//! Ovals and polygons as parts of a design, against results known from theory.

use std::f64::consts::{PI, SQRT_2};

use bh_model::{
    Anchor, Axle, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Placement, Point,
    Route, Site, Station, Structure, Vehicle, joints, toggle_trim,
};
use bh_sim::{Analysis, Crossing, Driving, FRAMES_PER_SECOND, Support};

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

fn block(from: f64, to: f64, y: f64, height: f64) -> Anchor {
    Anchor {
        body: Member {
            material: MaterialId::Steel,
            ..straight(height, &[(from, y), (to, y)])
        },
        goes_on: None,
    }
}

fn analyse(members: Vec<Member>, anchors: Vec<Anchor>) -> Analysis {
    Analysis::new(
        &Structure::from(members),
        &Site {
            anchors,
            ..Site::default()
        },
        WIDTH,
    )
    .unwrap()
}

/// Weight for each cubic metre.
fn weight() -> f64 {
    MaterialId::Timber.properties().density * GRAVITY
}

/// The area of timber that weighs as much as all members do.
fn area(analysis: &Analysis) -> f64 {
    let weights = analysis.under_own_weight().weights;
    let newtons: f64 = weights.iter().map(|weight| weight.newtons[1]).sum();
    -newtons / (weight() * WIDTH)
}

fn area_in(ring: &[Point]) -> f64 {
    let corners = ring.iter().zip(ring.iter().cycle().skip(1));
    let twice: f64 = corners.map(|(a, b)| a.x * b.y - a.y * b.x).sum();
    twice.abs() / 2.0
}

fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = (actual / expected - 1.0).abs();
    assert!(error < tolerance, "{actual} is not {expected}: {error}");
}

#[test]
fn a_triangle_out_of_a_wall_sinks_as_a_wedge_does() {
    let (length, root) = (24.0f64, 2.0);
    // Its base is 2 m into the wall.
    let base = root * (length + 2.0) / length;
    let wedge = member(CurveType::Triangle, base, &[(-2.0, 0.0), (length, 0.0)]);
    let analysis = analyse(vec![wedge], vec![block(-6.0, 0.0, 0.0, 8.0)]);
    // Bending alone: the moment grows with x³ from the tip, and so does the stiffness.
    // Shear and the give of the bolts in the wall add a little.
    let stiffness = MaterialId::Timber.properties().youngs_modulus * root * root;
    assert_within(analysis.sag(), weight() * length.powi(4) / stiffness, 0.09);
}

#[test]
fn shapes_on_two_circles_bend_as_theory_says() {
    let depth = 2.0;
    // How far out the middle of each half is, as a share of its length. The octagon is as deep as its
    // box up to `flat`, and then loses as much depth as it gains length, out of half of each.
    let (flat, rest) = (SQRT_2 - 1.0, 2.0 - SQRT_2);
    let octagon = (flat * flat / 2.0 + flat * rest + rest * rest / 2.0
        - flat * rest * rest / 2.0
        - rest.powi(3) / 3.0)
        / (flat + rest - rest * rest / 2.0);
    // The shortest is hardly a beam, and the circles that hold it are nearer to the middle.
    for (half, tolerance) in [(4.0, 0.03), (8.0, 0.02), (16.0, 0.02)] {
        for (curve, middle) in [
            (CurveType::Oval, 4.0 / (3.0 * PI)),
            (CurveType::Hexagon, 7.0 / 18.0),
            (CurveType::Octagon, octagon),
        ] {
            let beam = member(curve, depth, &[(-half, 0.0), (half, 0.0)]);
            let share = beam.area().unwrap() / 2.0;
            let held = 0.75 * half;
            let circle = |x| Member {
                material: MaterialId::Steel,
                ..member(CurveType::Circle, 0.4, &[(x, 0.0)])
            };
            let blocks = [-held, held].map(|x| block(x - 0.5, x + 0.5, 0.0, 3.0));
            let members = vec![beam, circle(-held), circle(held)];
            let analysis = analyse(members, blocks.to_vec());
            let (mesh, result) = (analysis.mesh(), analysis.under_own_weight());
            let bottom = (mesh.members[0].clone())
                .find(|&n| mesh.nodes[n][0].abs() < 1e-9 && (mesh.nodes[n][1] + 1.0).abs() < 1e-9)
                .expect("a node at the bottom in the middle");
            let stress =
                result.stress[bottom].signed() * MaterialId::Timber.properties().tensile_strength;
            let moment = weight() * share * (held - middle * half);
            assert_within(stress, moment * 6.0 / (depth * depth), tolerance);
        }
    }
}

#[test]
fn a_merged_shape_weighs_only_what_it_adds() {
    let beam = straight(1.0, &[(-6.0, 0.0), (6.0, 0.0)]);
    for curve in [
        CurveType::Oval,
        CurveType::Triangle,
        CurveType::Hexagon,
        CurveType::Octagon,
    ] {
        let plate = member(curve, 3.0, &[(0.5, 0.3), (3.5, 0.3)]);
        let structure = Structure::from(vec![beam.clone(), plate.clone()]);
        let shared = joints(&structure, &Site::default()).unwrap()[0]
            .region
            .clone();
        let anchors = vec![block(-9.0, -4.0, 0.0, 3.0)];
        let analysis = analyse(vec![beam.clone(), plate.clone()], anchors);
        let expected = 12.0 + plate.area().unwrap() - area_in(&shared.boundary);
        assert_within(area(&analysis), expected, 0.01);
    }
}

#[test]
fn a_trimmed_shape_is_what_is_left_of_it() {
    // Its right half sticks out of a post that is as wide as half of it.
    let octagon = member(CurveType::Octagon, 4.0, &[(-2.0, 0.0), (2.0, 0.0)]);
    let post = straight(2.0, &[(-1.0, -6.0), (-1.0, 6.0)]);
    let site = Site {
        anchors: vec![block(-4.0, 2.0, -6.0, 2.0)],
        ..Site::default()
    };
    let mut structure = Structure::from(vec![octagon.clone(), post.clone()]);
    let whole = area(&Analysis::new(&structure, &site, WIDTH).unwrap());
    let out = Point { x: 1.0, y: 0.0 };
    structure.trims = toggle_trim(&structure, &site, 0, out).unwrap();
    let left = area(&Analysis::new(&structure, &site, WIDTH).unwrap());
    assert_within(whole - left, octagon.area().unwrap() / 2.0, 0.01);
}

#[test]
fn a_beam_can_rest_on_ovals_that_slide_in_it() {
    let beam = straight(1.0, &[(-13.0, 0.0), (13.0, 0.0)]);
    let oval = |x: f64| member(CurveType::Oval, 0.5, &[(x - 0.25, 0.0), (x + 0.25, 0.0)]);
    let site = Site {
        anchors: vec![block(-13.0, -11.0, 0.0, 3.0), block(11.0, 13.0, 0.0, 3.0)],
        ..Site::default()
    };
    let mut structure = Structure::from(vec![beam, oval(-12.0), oval(12.0)]);
    structure.joints = (joints(&structure, &site).unwrap().iter())
        .map(|joint| JointSetting {
            between: joint.between,
            near: joint.near,
            joint: match joint.between {
                [a, PartId::Anchor(_)] => JointType::Slide { kept: Some(a) },
                [PartId::Member(0), PartId::Member(b)] => JointType::Slide {
                    kept: Some(PartId::Member(b)),
                },
                _ => unreachable!("only the beam overlaps other members"),
            },
        })
        .collect();
    let held = Analysis::new(&structure, &site, WIDTH).unwrap();
    let up: f64 = (held.under_own_weight().ground.iter())
        .map(|force| force.newtons[1])
        .sum();
    assert_within(up, area(&held) * weight() * WIDTH, 1e-3);
}

#[test]
fn a_truck_drives_over_the_flat_side_of_a_hexagon() {
    // Level with the banks between them, and with its corners in them.
    let hexagon = Member {
        road: true,
        material: MaterialId::Steel,
        ..member(CurveType::Hexagon, 2.0, &[(-20.0, -1.0), (20.0, -1.0)])
    };
    let site = Site {
        anchors: vec![block(-22.0, -9.0, -2.0, 4.0), block(9.0, 22.0, -2.0, 4.0)],
        ..Site::default()
    };
    let truck = Vehicle {
        axles: [(0.0, 8e3), (4.0, 12e3)]
            .map(|(position, mass)| Axle { position, mass })
            .to_vec(),
        centre_height: 1.4,
        speed: 6.0,
    };
    let route = Route {
        from: Point { x: -14.0, y: 0.0 },
        to: Point { x: 14.0, y: 0.0 },
    };
    let structure = Structure::from(vec![hexagon]);
    let mut crossing = Crossing::new(&structure, &site, WIDTH, &truck, &route).unwrap();
    let recording = crossing.record(9 * FRAMES_PER_SECOND);
    let states = &recording.vehicle;
    assert_eq!(states.last().unwrap().driving, Driving::Arrived);
    assert!(
        states
            .iter()
            .all(|state| state.support() == Support::AllWheels)
    );
}

/// On two steel posts, 0.6 of half its length to each side, that keep their space where they are glued.
fn on_posts(shape: Member, half: f64, width: f64, is_glued: bool) -> (Structure, Site) {
    let out = 0.6 * half;
    let post = |x: f64| Member {
        material: MaterialId::Steel,
        ..straight(width, &[(x, -8.0), (x, 0.8)])
    };
    let site = Site {
        anchors: vec![block(-out - 3.0, out + 3.0, -8.0, 2.0)],
        ..Site::default()
    };
    let mut structure = Structure::from(vec![shape, post(-out), post(out)]);
    if is_glued {
        structure.joints = (joints(&structure, &site).unwrap().iter())
            .filter(|joint| matches!(joint.between, [_, PartId::Member(_)]))
            .map(|joint| JointSetting {
                between: joint.between,
                near: joint.near,
                joint: JointType::Glued {
                    kept: Some(joint.between[1]),
                },
            })
            .collect();
    }
    (structure, site)
}

/// Almost the same as a pointed shape, drawn point by point. Its slender ends are a little thicker.
fn drawn(curve: CurveType, half: f64, height: f64) -> Member {
    let points: &[(f64, f64)] = match curve {
        CurveType::Triangle => &[(-1.0, 1.0), (1.0, 0.005)],
        CurveType::Hexagon => &[(-1.0, 0.005), (-0.5, 1.0), (0.5, 1.0), (1.0, 0.005)],
        _ => unreachable!("not drawn here"),
    };
    let station = |&(x, share): &(f64, f64)| Station {
        position: Point {
            x: x * half,
            y: 0.0,
        },
        height: share * height,
    };
    let mut member = straight(height, &[]);
    member.stations = points.iter().map(station).collect();
    member
}

#[test]
fn shapes_on_posts_sag_as_ones_drawn_point_by_point() {
    for curve in [CurveType::Triangle, CurveType::Hexagon] {
        for half in [3.0, 5.0, 12.0, 20.0] {
            for is_glued in [false, true] {
                let shape = member(curve, 2.0, &[(-half, 0.0), (half, 0.0)]);
                let [ours, theirs] = [shape, drawn(curve, half, 2.0)].map(|member| {
                    let (structure, site) = on_posts(member, half, 1.0, is_glued);
                    Analysis::new(&structure, &site, WIDTH).unwrap().sag()
                });
                assert_within(ours, theirs, 0.15);
            }
        }
    }
}

#[test]
fn long_shapes_are_cut_where_posts_go_through_and_where_trimmed() {
    let half = 20.0;
    for curve in [CurveType::Oval, CurveType::Hexagon, CurveType::Octagon] {
        let shape = || member(curve, 2.0, &[(-half, 0.0), (half, 0.0)]);
        let weight_of = |structure: &Structure, site: &Site| {
            area(&Analysis::new(structure, site, WIDTH).unwrap())
        };
        // Elements are kept or left out whole (#177).
        let whole = shape().area().unwrap();
        // The posts keep their space, and are held there whatever is around them.
        let (glued, site) = on_posts(shape(), half, 1.5, true);
        let mut apart = glued.clone();
        for setting in &mut apart.joints {
            setting.joint = JointType::Bolted;
        }
        let shared: f64 = joints(&glued, &site)
            .unwrap()
            .iter()
            .filter(|joint| matches!(joint.between, [_, PartId::Member(_)]))
            .map(|joint| area_in(&joint.region.boundary))
            .sum();
        assert!(shared > 2.0);
        let given_up = weight_of(&apart, &site) - weight_of(&glued, &site);
        assert!(
            (given_up - shared).abs() < 0.02 * whole,
            "{curve:?}: {given_up} not {shared}"
        );

        // Without what is between the posts, each end stands on its own.
        let mut trimmed = apart.clone();
        let middle = Point { x: 0.0, y: 0.0 };
        trimmed.trims = toggle_trim(&trimmed, &site, 0, middle).unwrap();
        let cut: f64 = (bh_model::trimmed(&trimmed, &site).unwrap()[0]
            .regions
            .iter())
        .map(|region| area_in(&region.boundary))
        .sum();
        let gone = weight_of(&apart, &site) - weight_of(&trimmed, &site);
        assert!(
            (gone - cut).abs() < 0.02 * whole,
            "{curve:?}: {gone} not {cut}"
        );
    }
}
