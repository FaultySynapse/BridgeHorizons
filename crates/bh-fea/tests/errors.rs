//! What the solver refuses, and why.

mod support;

use bh_fea::{Axis, FeaError, Loads, MaterialPoint, Mesh, Model, Solver, Stiffness, Tie};
use support::*;

fn model(mesh: Mesh, supports: Vec<(usize, Axis)>) -> Model {
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    }
}

fn error(model: Model) -> Option<FeaError> {
    Solver::new(model).err()
}

#[test]
fn a_structure_that_can_move_is_unstable_at_any_size() {
    for (along, across) in [(1, 1), (10, 2), (100, 2), (200, 4), (400, 2)] {
        let length = along as f64;
        let mesh = bar(length, 1.0, along, across);
        let left = node_at(&mesh, 0.0, 0.0);
        let right = node_at(&mesh, length, 0.0);
        for supports in [
            vec![],
            // Free to turn about the left end.
            vec![(left, Axis::X), (left, Axis::Y)],
            // Free to slide along.
            vec![(left, Axis::Y), (right, Axis::Y)],
        ] {
            let result = error(model(mesh.clone(), supports));
            assert!(
                matches!(result, Some(FeaError::Unstable { .. })),
                "{along}: {result:?}"
            );
        }
    }
}

#[test]
fn a_very_slender_span_is_still_stable() {
    // 1000 times longer than deep.
    let solver = simple_span(1000.0, 1.0, 200, 1);
    let mut loads = Loads::new(solver.model());
    loads.body(solver.model(), |_| [0.0, -1.0]).unwrap();
    let middle = node_at(&solver.model().mesh, 500.0, 0.0);
    let deflection = -solver.solve(&loads).unwrap().displacements[middle][1];
    let expected = 5.0 * 1000f64.powi(4) * 12.0 / (384.0 * E);
    assert!((deflection / expected - 1.0).abs() < 0.001);
}

#[test]
fn a_span_too_slender_for_its_mesh_is_refused_rather_than_wrong() {
    // 10,000 times longer than deep. The answer would be off by most of its value.
    let mesh = bar(500.0, 0.05, 20_000, 2);
    let (left, right) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, 500.0, 0.0));
    let supports = vec![(left, Axis::X), (left, Axis::Y), (right, Axis::Y)];
    let result = error(model(mesh, supports));
    assert!(
        matches!(result, Some(FeaError::TooFlexible { .. })),
        "{result:?}"
    );
}

#[test]
fn a_slender_part_is_found_beside_a_heavy_one() {
    let fixed = |mesh: &Mesh, x: f64| -> Vec<_> {
        (0..mesh.nodes.len())
            .filter(|&n| mesh.nodes[n][0] == x)
            .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
            .collect()
    };
    let mut mesh = bar(50.0, 50.0, 4, 4);
    let mut supports = fixed(&mesh, 50.0);
    let (first, _) = mesh.append(&bar(200.0, 0.05, 8000, 2));
    supports.extend(fixed(&mesh, 0.0));
    match error(model(mesh, supports)) {
        Some(FeaError::TooFlexible { node }) => assert!(node >= first),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_small_plate_on_a_long_span_is_not_mistaken_for_an_inaccurate_part() {
    for (length, height, plate) in [(60.0, 0.1, 0.05), (100.0, 0.2, 0.05), (150.0, 0.5, 0.1)] {
        let (left, base) = (length / 2.0, -plate / 2.0);
        let columns = (2.0 * length / height) as usize;
        let mut mesh = bar(length, height, columns, 2);
        let (first_end, last_end) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, length, 0.0));
        let supports = vec![
            (first_end, Axis::X),
            (first_end, Axis::Y),
            (last_end, Axis::Y),
        ];
        let shape = Mesh::mapped(2, 2, 0, |s, t| [left + plate * s, base + plate * t]);
        let (_, first) = mesh.append(&shape);
        let find = |x: f64, y: f64, (columns, rows): (f64, f64), first: usize| {
            let (a, b) = (x * columns, y * rows);
            let (i, j) = (a.floor(), b.floor());
            MaterialPoint {
                element: first + i as usize * rows as usize + j as usize,
                local: [2.0 * (a - i) - 1.0, 2.0 * (b - j) - 1.0],
            }
        };
        let ties = tie_square(
            plate,
            2,
            [left, base],
            |x, y| find(x / length, y / height + 0.5, (columns as f64, 2.0), 0),
            |x, y| find((x - left) / plate, (y - base) / plate, (2.0, 2.0), first),
        );
        assert_eq!(
            error(Model {
                ties,
                ..model(mesh, supports)
            }),
            None
        );
    }
}

#[test]
fn a_piece_one_element_wide_is_not_softer_than_a_finer_one() {
    let sag = |along, across| {
        let mesh = bar(3.7, 1.0, along, across);
        let (left, right) = (node_at(&mesh, 0.0, -0.5), node_at(&mesh, 3.7, -0.5));
        let supports = vec![(left, Axis::X), (left, Axis::Y), (right, Axis::Y)];
        let solver = Solver::new(model(mesh, supports)).unwrap();
        let mut loads = Loads::new(solver.model());
        loads.body(solver.model(), |_| [0.0, -77e3]).unwrap();
        let moved = solver.solve(&loads).unwrap().displacements;
        moved.iter().flatten().fold(0.0f64, |a, u| a.max(u.abs()))
    };
    let fine = sag(16, 8);
    for (along, across) in [(1, 1), (1, 2), (1, 4), (4, 1)] {
        let ratio = sag(along, across) / fine;
        // A coarse mesh is stiffer, never much softer.
        assert!(ratio < 1.05 && ratio > 0.5, "{along} by {across}: {ratio}");
    }
}

#[test]
fn a_single_element_works_at_any_shape_and_angle() {
    for step in 0..60 {
        let angle = 0.1 * f64::from(step);
        let (s, c) = angle.sin_cos();
        let (length, bow) = (1.0 + 0.07 * f64::from(step), 0.004 * f64::from(step));
        let mesh = Mesh::mapped(1, 1, 0, |along, across| {
            let x = length * along;
            let y = (across - 0.5) * (1.0 - 0.4 * along) + bow * along * (1.0 - along);
            [c * x - s * y, s * x + c * y]
        });
        // Pinned at one end, and held across its length at the other.
        let end = node_at(&mesh, c * length, s * length);
        let roller = if c.abs() > s.abs() { Axis::Y } else { Axis::X };
        let supports = vec![
            (node_at(&mesh, 0.0, 0.0), Axis::X),
            (node_at(&mesh, 0.0, 0.0), Axis::Y),
            (end, roller),
        ];
        let solver = Solver::new(model(mesh, supports)).unwrap();
        let mut loads = Loads::new(solver.model());
        let middle = MaterialPoint {
            element: 0,
            local: [0.0, 0.0],
        };
        loads.point(solver.model(), middle, [6e4, -8e4]).unwrap();
        // 100 kN on a steel block a few metres long moves it by well under a millimetre.
        let solution = solver.solve(&loads).unwrap();
        assert!(
            solution
                .displacements
                .iter()
                .flatten()
                .all(|u| u.abs() < 1e-3),
            "{step}"
        );
    }
}

#[test]
fn a_sliding_tie_is_accepted_at_every_angle() {
    for degrees in 0..360 {
        let (s, c) = f64::from(degrees).to_radians().sin_cos();
        let mut model = model(
            bar(2.0, 1.0, 2, 1),
            vec![(0, Axis::X), (0, Axis::Y), (1, Axis::X)],
        );
        let at = |element| MaterialPoint {
            element,
            local: [0.0, 0.0],
        };
        model.ties.push(Tie {
            a: at(0),
            b: at(1),
            stiffness: Stiffness::along([c, s], 1e9),
        });
        assert_eq!(error(model), None, "{degrees}");
    }
}

#[test]
fn loads_can_be_kept_and_combined() {
    struct Prepared {
        solver: Solver,
        weight: Loads,
    }
    let solver = simple_span(4.0, 1.0, 4, 2);
    let mut weight = Loads::new(solver.model());
    weight.body(solver.model(), |_| [0.0, -1e3]).unwrap();
    let kept = Prepared { solver, weight };
    let mut doubled = kept.weight.clone();
    doubled.add(&kept.weight, 1.0).unwrap();
    let solution = kept.solver.solve(&doubled).unwrap();
    let reactions = kept.solver.reactions(&solution, &doubled);
    assert!((reactions[1] + reactions[2] - 8e3).abs() < 1e-3);
}

#[test]
fn a_support_listed_twice_is_not_counted_twice() {
    let mesh = bar(4.0, 1.0, 4, 2);
    let (left, right) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, 4.0, 0.0));
    let supports = vec![
        (left, Axis::X),
        (left, Axis::Y),
        (left, Axis::Y),
        (right, Axis::Y),
    ];
    let solver = Solver::new(model(mesh, supports)).unwrap();
    let mut loads = Loads::new(solver.model());
    loads.body(solver.model(), |_| [0.0, -1e3]).unwrap();
    let reactions = solver.reactions(&solver.solve(&loads).unwrap(), &loads);
    assert!((reactions[1..].iter().sum::<f64>() - 4e3).abs() < 1e-3);
}

#[test]
fn a_part_that_nothing_holds_is_unstable() {
    let mut mesh = bar(4.0, 1.0, 4, 1);
    let supports = vec![
        (node_at(&mesh, 0.0, 0.0), Axis::X),
        (node_at(&mesh, 0.0, 0.0), Axis::Y),
        (node_at(&mesh, 4.0, 0.0), Axis::Y),
    ];
    let (first, element) = mesh.append(&bar(4.0, 1.0, 4, 1));
    let loose = model(mesh, supports);
    match error(loose.clone()) {
        Some(FeaError::Unstable { node }) => assert!(node >= first),
        other => panic!("{other:?}"),
    }
    // One pin lets it swing. Two hold it.
    let pin = |i: usize| Tie {
        a: MaterialPoint {
            element: i,
            local: [0.0, 0.0],
        },
        b: MaterialPoint {
            element: element + i,
            local: [0.0, 0.0],
        },
        stiffness: Stiffness::uniform(1e12),
    };
    let one = Model {
        ties: vec![pin(0)],
        ..loose.clone()
    };
    assert!(matches!(error(one), Some(FeaError::Unstable { .. })));
    let two = Model {
        ties: vec![pin(0), pin(3)],
        ..loose
    };
    assert_eq!(error(two), None);
}

#[test]
fn malformed_models_are_refused() {
    let good = || {
        model(
            bar(2.0, 1.0, 2, 1),
            vec![(0, Axis::X), (0, Axis::Y), (1, Axis::X)],
        )
    };
    assert_eq!(error(good()), None);

    let mut bad = good();
    bad.mesh.nodes[3][0] = f64::NAN;
    assert_eq!(error(bad), Some(FeaError::InvalidNumber));

    let mut bad = good();
    bad.sections[0].thickness = 0.0;
    assert_eq!(error(bad), Some(FeaError::InvalidNumber));

    let mut bad = good();
    bad.mesh.elements[1].nodes[2] = 999;
    assert_eq!(error(bad), Some(FeaError::MissingReference));

    let mut bad = good();
    bad.mesh.elements[0].section = 1;
    assert_eq!(error(bad), Some(FeaError::MissingReference));

    let mut bad = good();
    bad.supports.push((999, Axis::X));
    assert_eq!(error(bad), Some(FeaError::MissingReference));

    let mut bad = good();
    bad.mesh.nodes.push([0.0, 0.0]);
    let node = bad.mesh.nodes.len() - 1;
    assert_eq!(error(bad), Some(FeaError::UnusedNode { node }));

    let mut bad = good();
    bad.mesh.nodes.iter_mut().for_each(|p| p[0] = -p[0]);
    assert_eq!(error(bad), Some(FeaError::InvertedElement { element: 0 }));

    let mut bad = good();
    let at = |element| MaterialPoint {
        element,
        local: [0.0, 0.0],
    };
    bad.ties.push(Tie {
        a: at(0),
        b: at(1),
        stiffness: Stiffness {
            xx: -1.0,
            xy: 0.0,
            yy: 1.0,
        },
    });
    assert_eq!(error(bad), Some(FeaError::InvalidNumber));
}

#[test]
fn an_empty_model_solves_to_nothing() {
    let solver = Solver::new(Model::default()).unwrap();
    assert!(
        solver
            .solve(&Loads::new(solver.model()))
            .unwrap()
            .displacements
            .is_empty()
    );
}

#[test]
fn bad_loads_are_refused() {
    let solver = simple_span(4.0, 1.0, 4, 1);
    let mut loads = Loads::new(solver.model());
    let at = |element, x| MaterialPoint {
        element,
        local: [x, 0.0],
    };
    assert_eq!(
        loads.point(solver.model(), at(99, 0.0), [0.0; 2]),
        Err(FeaError::MissingReference)
    );
    assert_eq!(
        loads.point(solver.model(), at(0, 1.5), [0.0; 2]),
        Err(FeaError::InvalidNumber)
    );
    assert_eq!(
        loads.point(solver.model(), at(0, 0.0), [f64::INFINITY, 0.0]),
        Err(FeaError::InvalidNumber)
    );
}
