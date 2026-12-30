//! The solver against known analytical results. Each test states its tolerance.

mod support;

use std::f64::consts::FRAC_PI_2;

use bh_fea::{
    Axis, Element, Loads, MaterialPoint, Mesh, Model, Side, Solution, Solver, Stress, Vec2,
};
use support::*;

#[track_caller]
fn assert_within(actual: f64, expected: f64, tolerance: f64) {
    let error = actual / expected - 1.0;
    assert!(
        error.abs() <= tolerance,
        "expected {expected:e}, got {actual:e}: off by {:.3}%, allowed {:.3}%",
        100.0 * error,
        100.0 * tolerance
    );
}

/// Asserts that errors on successively halved meshes keep falling, by at least `factor` each time.
#[track_caller]
fn assert_converges(errors: &[f64], factor: f64) {
    for pair in errors.windows(2) {
        assert!(
            pair[1] * factor < pair[0],
            "errors did not fall: {errors:?}"
        );
    }
}

/// Stress normal to a cut whose outward direction is `(c, s)`.
fn normal_stress(stress: Stress, c: f64, s: f64) -> f64 {
    stress.xx * c * c + stress.yy * s * s + 2.0 * stress.xy * s * c
}

fn traction_from(stress: Stress, normal: Vec2) -> Vec2 {
    [
        stress.xx * normal[0] + stress.xy * normal[1],
        stress.xy * normal[0] + stress.yy * normal[1],
    ]
}

#[test]
fn patch_test_reproduces_constant_stress_on_a_distorted_mesh() {
    // Straight-sided but irregular elements. Constant strain must survive to rounding error.
    let mut mesh = Mesh::mapped(3, 3, 0, |s, t| [3.0 * s, 2.0 * t]);
    let interior = |p: Vec2| p[0] > 0.01 && p[0] < 2.99 && p[1] > 0.01 && p[1] < 1.99;
    let corners: Vec<usize> = mesh
        .elements
        .iter()
        .flat_map(|e| e.nodes[..4].to_vec())
        .collect();
    for (i, p) in mesh.nodes.iter_mut().enumerate() {
        if interior(*p) && corners.contains(&i) {
            let seed = i as f64;
            p[0] += 0.18 * (seed * 1.7).sin();
            p[1] += 0.12 * (seed * 2.3).cos();
        }
    }
    for e in mesh.elements.clone() {
        for side in 0..4 {
            let (a, b) = (
                mesh.nodes[e.nodes[side]],
                mesh.nodes[e.nodes[(side + 1) % 4]],
            );
            mesh.nodes[e.nodes[side + 4]] = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        }
    }
    let applied = Stress {
        xx: 3e6,
        yy: -2e6,
        xy: 1e6,
    };
    let origin = node_at(&mesh, 0.0, 0.0);
    let right = node_at(&mesh, 3.0, 0.0);
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(0.5)],
        supports: vec![(origin, Axis::X), (origin, Axis::Y), (right, Axis::Y)],
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    for i in 0..3 {
        for (element, side, normal) in [
            (3 * i, Side::Bottom, [0.0, -1.0]),
            (3 * i + 2, Side::Top, [0.0, 1.0]),
            (i, Side::Left, [-1.0, 0.0]),
            (6 + i, Side::Right, [1.0, 0.0]),
        ] {
            loads
                .traction(solver.model(), element, side, |_| {
                    traction_from(applied, normal)
                })
                .unwrap();
        }
    }
    let solution = solver.solve(&loads).unwrap();
    for element in 0..9 {
        for s in solver.nodal_stresses(&solution, element) {
            for (actual, expected) in [(s.xx, applied.xx), (s.yy, applied.yy), (s.xy, applied.xy)] {
                assert!((actual - expected).abs() < 1e-3, "{actual} != {expected}");
            }
        }
    }
}

#[test]
fn bar_in_tension_stretches_by_pl_over_ae() {
    let (length, height, thickness, stress) = (4.0, 0.5, 0.2, 50e6);
    let mesh = bar(length, height, 4, 2);
    let mut supports: Vec<_> = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .map(|n| (n, Axis::X))
        .collect();
    supports.push((node_at(&mesh, 0.0, 0.0), Axis::Y));
    let tip = node_at(&mesh, length, 0.0);
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(thickness)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    pull_end(&solver, &mut loads, 4, 2, [stress, 0.0]);
    let solution = solver.solve(&loads).unwrap();
    assert_within(solution.displacements[tip][0], stress * length / E, 1e-9);
    let pulled: f64 = solver.reactions(&solution, &loads).iter().sum();
    assert_within(pulled, -stress * height * thickness, 1e-9);
}

/// Tip deflection of a bar with one end fully fixed and a shear load on the other.
fn clamped_cantilever(length: f64, along: usize, across: usize) -> f64 {
    let mesh = bar(length, 1.0, along, across);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let tip = node_at(&mesh, length, 0.0);
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    pull_end(&solver, &mut loads, along, across, [0.0, 1e6]);
    solver.solve(&loads).unwrap().displacements[tip][1]
}

#[test]
fn cantilever_deflection_matches_timoshenko() {
    let shear_modulus = E / (2.0 * (1.0 + NU));
    // Bending plus shear, for a unit square section and a 1 MN load.
    let timoshenko = |l: f64| 1e6 * (4.0 * l.powi(3) / E + l / (5.0 / 6.0 * shear_modulus));
    // Even one element through the depth is close.
    assert_within(clamped_cantilever(20.0, 10, 1), timoshenko(20.0), 0.01);
    assert_within(clamped_cantilever(20.0, 40, 2), timoshenko(20.0), 0.002);
    // The theory ignores that a fixed end stops a deep beam from warping, worth 1.5% here.
    assert_within(clamped_cantilever(2.0, 8, 4), timoshenko(2.0), 0.02);
}

/// Error in tip deflection for a cantilever whose root is free to warp, which has an exact
/// solution: Timoshenko and Goodier, "Theory of Elasticity", article 21.
fn warping_cantilever_error(length: f64, along: usize, across: usize) -> f64 {
    let mesh = bar(length, 1.0, along, across);
    let (root, tip) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, length, 0.0));
    let supports = vec![
        (root, Axis::X),
        (root, Axis::Y),
        (node_at(&mesh, 0.0, 0.5), Axis::X),
    ];
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let load = 1e6;
    let shear = |y: f64| 6.0 * load * (0.25 - y * y);
    let mut loads = Loads::new(solver.model());
    for j in 0..across {
        let last = (along - 1) * across + j;
        loads
            .traction(solver.model(), last, Side::Right, |p| [0.0, shear(p[1])])
            .unwrap();
        loads
            .traction(solver.model(), j, Side::Left, |p| {
                [12.0 * load * length * p[1], -shear(p[1])]
            })
            .unwrap();
    }
    let deflection = solver.solve(&loads).unwrap().displacements[tip][1];
    let exact = 4.0 * load * length.powi(3) / E + (4.0 + 5.0 * NU) * load * length / (2.0 * E);
    (deflection / exact - 1.0).abs()
}

#[test]
fn cantilever_deflection_matches_the_exact_solution() {
    for length in [2.0, 20.0] {
        let columns = length as usize;
        let errors = [2, 4, 8].map(|n| warping_cantilever_error(length, columns * n, n));
        assert!(
            errors[0] < 0.001 && errors[2] < 1e-4,
            "{length}: {errors:?}"
        );
        assert_converges(&errors, 2.0);
    }
}

#[test]
fn simple_span_under_self_weight() {
    let (length, height, weight) = (10.0, 1.0, 77e3);
    let (along, across) = (20, 2);
    let solver = simple_span(length, height, along, across);
    let mut loads = Loads::new(solver.model());
    loads.body(solver.model(), |_| [0.0, -weight]).unwrap();
    let solution = solver.solve(&loads).unwrap();

    let inertia = height.powi(3) / 12.0;
    let shear_modulus = E / (2.0 * (1.0 + NU));
    let bending = 5.0 * weight * length.powi(4) / (384.0 * E * inertia);
    let shear = weight * length.powi(2) / (8.0 * 5.0 / 6.0 * shear_modulus * height);
    let middle = node_at(&solver.model().mesh, length / 2.0, 0.0);
    // Includes the small local give at the point supports.
    assert_within(-solution.displacements[middle][1], bending + shear, 0.005);

    // Mc/I, plus the small share that beam theory leaves out; Timoshenko and Goodier, article 22.
    let peak = weight * (length.powi(2) / 8.0 * (height / 2.0) / inertia + 0.2);
    let bottom = MaterialPoint {
        element: along / 2 * across,
        local: [-1.0, -1.0],
    };
    assert_within(solver.stress_at(&solution, bottom).xx, peak, 0.001);

    let reactions = solver.reactions(&solution, &loads);
    assert!(reactions[0].abs() < 1.0);
    assert_within(reactions[1], weight * length / 2.0, 1e-9);
    assert_within(reactions[2], weight * length / 2.0, 1e-9);
}

/// Bending moment at midspan of a simple span, from stress across the cut.
fn midspan_moment(solver: &Solver, solution: &Solution, along: usize, across: usize) -> f64 {
    let size = 1.0 / across as f64;
    let mut moment = 0.0;
    // Average the elements on both sides of the cut. Simpson's rule through each.
    for (column, end) in [(along / 2 - 1, 1.0), (along / 2, -1.0)] {
        for j in 0..across {
            for (local, weight) in [(-1.0, 1.0), (0.0, 4.0), (1.0, 1.0)] {
                let y = (j as f64 + (local + 1.0) / 2.0) * size - 0.5;
                let at = MaterialPoint {
                    element: column * across + j,
                    local: [end, local],
                };
                let stress = solver.stress_at(solution, at).xx;
                moment -= 0.5 * stress * y * weight * size / 6.0;
            }
        }
    }
    moment
}

#[test]
fn moving_load_follows_the_influence_line() {
    let (length, along, across, load) = (12.0, 24, 2, 1e5);
    let solver = simple_span(length, 1.0, along, across);
    for step in 1..24 {
        let x = 0.5 * f64::from(step);
        let mut loads = Loads::new(solver.model());
        loads
            .point(
                solver.model(),
                on_top(length, along, across, x),
                [0.0, -load],
            )
            .unwrap();
        let solution = solver.solve(&loads).unwrap();
        let expected = load * x.min(length - x) / 2.0;
        let moment = midspan_moment(&solver, &solution, along, across);
        // Close even with the load on the cut itself.
        assert_within(moment, expected, 1e-3);
        assert_within(
            solver.reactions(&solution, &loads)[1],
            load * (1.0 - x / length),
            1e-9,
        );
    }
}

/// Largest error in hoop stress on the curved edges, relative to the peak.
///
/// A quarter ring from radius 3 to 4 in pure bending; Timoshenko and Goodier, "Theory of
/// Elasticity", article 29.
fn curved_beam_error(along: usize, across: usize) -> f64 {
    let (a, b, moment): (f64, f64, f64) = (3.0, 4.0, 1e6);
    let log = (b / a).ln();
    let n = (b * b - a * a).powi(2) - 4.0 * a * a * b * b * log * log;
    let hoop = move |r: f64| {
        -4.0 * moment / n
            * (-(a * b / r).powi(2) * log + b * b * (r / b).ln() + a * a * (a / r).ln() + b * b
                - a * a)
    };
    // From the x axis anticlockwise. Across runs inwards, to keep the orientation.
    let mesh = Mesh::mapped(along, across, 0, |s, t| {
        let (r, angle) = (b - (b - a) * t, FRAC_PI_2 * s);
        [r * angle.cos(), r * angle.sin()]
    });
    let mut supports: Vec<_> = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0].abs() < 1e-9)
        .map(|n| (n, Axis::X))
        .collect();
    supports.push((node_at(&mesh, 0.0, a), Axis::Y));
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    for j in 0..across {
        loads
            .traction(solver.model(), j, Side::Left, |p| [0.0, -hoop(p[0])])
            .unwrap();
    }
    let solution = solver.solve(&loads).unwrap();
    let mut worst = 0.0f64;
    // Away from the ends.
    for i in along / 4..3 * along / 4 {
        for (j, local, r) in [(0, -1.0, b), (across - 1, 1.0, a)] {
            let at = MaterialPoint {
                element: i * across + j,
                local: [0.0, local],
            };
            let angle = FRAC_PI_2 * (i as f64 + 0.5) / along as f64;
            let stress = solver.stress_at(&solution, at);
            let actual = normal_stress(stress, -angle.sin(), angle.cos());
            worst = worst.max((actual - hoop(r)).abs());
        }
    }
    worst / hoop(a).abs()
}

#[test]
fn curved_beam_stress_is_not_linear_through_the_depth() {
    let errors = [(4, 1), (8, 2), (16, 4)].map(|(along, across)| curved_beam_error(along, across));
    // Straight-beam theory would be wrong by about 10% here.
    assert!(errors[1] < 0.04 && errors[2] < 0.01, "{errors:?}");
    assert_converges(&errors, 2.5);
}

/// Peak stress over the applied stress at a round hole in a pulled plate.
///
/// A quarter plate, loaded on its outer edges with the exact stress in an infinite plate
/// (Kirsch), so the plate's size adds no error.
fn hole_stress_factor(cells: usize) -> f64 {
    let (radius, half) = (1.0f64, 4.0);
    let kirsch = |p: Vec2| {
        let (r2, angle) = (p[0] * p[0] + p[1] * p[1], p[1].atan2(p[0]));
        let (k, k2) = (radius * radius / r2, (radius * radius / r2).powi(2));
        let (c2, c4) = ((2.0 * angle).cos(), (4.0 * angle).cos());
        let (s2, s4) = ((2.0 * angle).sin(), (4.0 * angle).sin());
        Stress {
            xx: 1.0 - k * (1.5 * c2 + c4) + 1.5 * k2 * c4,
            yy: -k * (0.5 * c2 - c4) - 1.5 * k2 * c4,
            xy: -k * (0.5 * s2 + s4) + 1.5 * k2 * s4,
        }
    };
    // Around the hole from the x axis, then from the hole outwards, with small cells near it.
    let mesh = Mesh::mapped(2 * cells, cells, 0, |s, t| {
        let angle = FRAC_PI_2 * s;
        let (c, sn) = (angle.cos(), angle.sin());
        let edge = half / c.max(sn);
        let r = radius + (edge - radius) * (1.0 - t) * (1.0 - 0.7 * t);
        [r * c, r * sn]
    });
    let mut supports = Vec::new();
    for (n, p) in mesh.nodes.iter().enumerate() {
        if p[0].abs() < 1e-9 {
            supports.push((n, Axis::X));
        }
        if p[1].abs() < 1e-9 {
            supports.push((n, Axis::Y));
        }
    }
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    for i in 0..2 * cells {
        let normal = if i < cells { [1.0, 0.0] } else { [0.0, 1.0] };
        loads
            .traction(solver.model(), i * cells, Side::Bottom, |p| {
                traction_from(kirsch(p), normal)
            })
            .unwrap();
    }
    let solution = solver.solve(&loads).unwrap();
    let top = MaterialPoint {
        element: 2 * cells * cells - 1,
        local: [1.0, 1.0],
    };
    solver.stress_at(&solution, top).xx
}

#[test]
fn small_hole_triples_the_stress() {
    let errors = [4, 8, 16].map(|cells| (hole_stress_factor(cells) / 3.0 - 1.0).abs());
    assert!(
        errors[0] < 0.02 && errors[1] < 0.005 && errors[2] < 0.002,
        "{errors:?}"
    );
}

/// A post hanging from a beam fixed at both ends, pushed sideways and down at its foot.
/// Returns how far the foot moves along the load.
fn hung_post(cells: usize) -> f64 {
    let mut mesh = bar(8.0, 1.0, 8 * cells + 1, cells);
    // Drawn downwards, so across runs to the right.
    let post = Mesh::mapped(4 * cells + 1, cells, 0, |s, t| [3.8 + t, 0.5 - 4.0 * s]);
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0 || mesh.nodes[n][0] == 8.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let (_, first) = mesh.append(&post);
    let find = |along: f64, across: f64, columns: usize, first: usize| {
        let (a, b) = (along * columns as f64, across * cells as f64);
        let (i, j) = (a as usize, b as usize);
        MaterialPoint {
            element: first + i * cells + j,
            local: [2.0 * (a - i as f64) - 1.0, 2.0 * (b - j as f64) - 1.0],
        }
    };
    let ties = tie_square(
        1.0,
        cells,
        [3.8, -0.5],
        |x, y| find(x / 8.0, y + 0.5, 8 * cells + 1, 0),
        |x, y| find((0.5 - y) / 4.0, x - 3.8, 4 * cells + 1, first),
    );
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties,
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    for j in 0..cells {
        loads
            .traction(
                solver.model(),
                first + 4 * cells * cells + j,
                Side::Right,
                |_| [1e6, -1e6],
            )
            .unwrap();
    }
    let solution = solver.solve(&loads).unwrap();
    let foot = node_at(&solver.model().mesh, 4.3, -3.5);
    solution.displacements[foot][0] - solution.displacements[foot][1]
}

/// The same post and beam as one mesh, twice as thick where they overlap. No ties involved.
fn solid_hung_post(cells: usize) -> f64 {
    // Columns line up with the post, which spans 3.8 to 4.8.
    let columns = 8 * cells;
    let mut mesh = Mesh::mapped(columns, cells, 0, |s, t| {
        let x = 8.0 * s;
        let x = if x <= 4.0 {
            x * 0.95
        } else if x <= 5.0 {
            x - 0.2
        } else {
            4.8 + (x - 5.0) * 3.2 / 3.0
        };
        [x, t - 0.5]
    });
    for e in &mut mesh.elements[4 * cells * cells..5 * cells * cells] {
        e.section = 1;
    }
    let post = Mesh::mapped(3 * cells, cells, 0, |s, t| [3.8 + t, -0.5 - 3.0 * s]);
    let numbers: Vec<usize> = post
        .nodes
        .iter()
        .map(|p| {
            let shared = mesh
                .nodes
                .iter()
                .position(|q| (p[0] - q[0]).hypot(p[1] - q[1]) < 1e-9);
            shared.unwrap_or_else(|| {
                mesh.nodes.push(*p);
                mesh.nodes.len() - 1
            })
        })
        .collect();
    let last = mesh.elements.len() + (3 * cells - 1) * cells;
    mesh.elements.extend(post.elements.iter().map(|e| Element {
        nodes: e.nodes.map(|n| numbers[n]),
        ..*e
    }));
    let supports = (0..mesh.nodes.len())
        .filter(|&n| mesh.nodes[n][0] == 0.0 || mesh.nodes[n][0] == 8.0)
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let solver = Solver::new(Model {
        mesh,
        sections: vec![steel(1.0), steel(2.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![],
        cables: vec![],
    })
    .unwrap();
    let mut loads = Loads::new(solver.model());
    for j in 0..cells {
        loads
            .traction(solver.model(), last + j, Side::Right, |_| [1e6, -1e6])
            .unwrap();
    }
    let solution = solver.solve(&loads).unwrap();
    let foot = node_at(&solver.model().mesh, 4.3, -3.5);
    solution.displacements[foot][0] - solution.displacements[foot][1]
}

#[test]
fn separate_meshes_tied_where_they_overlap_act_as_one() {
    // The tied meshes do not line up. Ties ten times softer, or locked elements, would fail.
    let solid = solid_hung_post(8);
    assert_within(hung_post(1), solid, 0.06);
    assert_within(hung_post(2), solid, 0.03);
    assert_within(hung_post(4), solid, 0.03);
}
