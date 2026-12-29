//! What the solver refuses, and why.

mod support;

use bh_fea::{Axis, FeaError, Loads, MaterialPoint, Mesh, Model, Solver, Tie};
use support::*;

fn model(mesh: Mesh, supports: Vec<(usize, Axis)>) -> Model {
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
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
    loads.body(|_| [0.0, -1.0]).unwrap();
    let middle = node_at(&solver.model().mesh, 500.0, 0.0);
    let deflection = -solver.solve(&loads).displacements[middle][1];
    let expected = 5.0 * 1000f64.powi(4) * 12.0 / (384.0 * E);
    assert!((deflection / expected - 1.0).abs() < 0.001);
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
        stiffness: [[1e12, 0.0], [0.0, 1e12]],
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
        stiffness: [[-1.0, 0.0], [0.0, 1.0]],
    });
    assert_eq!(error(bad), Some(FeaError::InvalidNumber));
}

#[test]
fn an_empty_model_solves_to_nothing() {
    let solver = Solver::new(Model::default()).unwrap();
    assert!(
        solver
            .solve(&Loads::new(solver.model()))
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
        loads.point(at(99, 0.0), [0.0; 2]),
        Err(FeaError::MissingReference)
    );
    assert_eq!(
        loads.point(at(0, 1.5), [0.0; 2]),
        Err(FeaError::InvalidNumber)
    );
    assert_eq!(
        loads.point(at(0, 0.0), [f64::INFINITY, 0.0]),
        Err(FeaError::InvalidNumber)
    );
}
