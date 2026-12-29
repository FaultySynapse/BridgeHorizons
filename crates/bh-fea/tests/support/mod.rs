//! Shared by the benchmark tests and the timing example.
#![allow(dead_code)]

use bh_fea::{
    Axis, IsotropicElastic, Loads, MaterialPoint, Mesh, Model, Section, Side, Solver, Stiffness,
    Tie,
};

pub const E: f64 = 200e9;
pub const NU: f64 = 0.3;

pub fn steel(thickness: f64) -> Section {
    Section {
        material: IsotropicElastic::new(E, NU).unwrap(),
        thickness,
    }
}

/// A straight bar on the x axis, with y = 0 at mid-height. `across` must be even for a
/// node to sit at mid-height on the ends; one element across has a midside there.
pub fn bar(length: f64, height: f64, along: usize, across: usize) -> Mesh {
    Mesh::mapped(along, across, 0, |s, t| [length * s, height * (t - 0.5)])
}

pub fn node_at(mesh: &Mesh, x: f64, y: f64) -> usize {
    mesh.nodes
        .iter()
        .position(|p| (p[0] - x).hypot(p[1] - y) < 1e-9)
        .expect("a node there")
}

/// Held at mid-height at both ends, free to slide at the right.
pub fn simple_span(length: f64, height: f64, along: usize, across: usize) -> Solver {
    let mesh = bar(length, height, along, across);
    let (left, right) = (node_at(&mesh, 0.0, 0.0), node_at(&mesh, length, 0.0));
    Solver::new(Model {
        mesh,
        sections: vec![steel(1.0)],
        supports: vec![(left, Axis::X), (left, Axis::Y), (right, Axis::Y)],
        ties: vec![],
    })
    .unwrap()
}

/// The point at `x` on the top edge of a [`bar`].
pub fn on_top(length: f64, along: usize, across: usize, x: f64) -> MaterialPoint {
    let position = x / length * along as f64;
    let column = (position as usize).min(along - 1);
    MaterialPoint {
        element: column * across + across - 1,
        local: [2.0 * (position - column as f64) - 1.0, 1.0],
    }
}

/// Ties two square-on overlapping bars of the same depth over their shared square.
///
/// `find_a` and `find_b` locate a position in each mesh. The stiffness was chosen by experiment;
/// see `docs/tech/analysis.md`.
pub fn tie_square(
    depth: f64,
    cells: usize,
    corner: [f64; 2],
    find_a: impl Fn(f64, f64) -> MaterialPoint,
    find_b: impl Fn(f64, f64) -> MaterialPoint,
) -> Vec<Tie> {
    const RULE: [(f64, f64); 3] = [
        (0.112_701_665_379_258_3, 5.0 / 18.0),
        (0.5, 8.0 / 18.0),
        (0.887_298_334_620_741_7, 5.0 / 18.0),
    ];
    let size = depth / cells as f64;
    let per_area = 1000.0 * E / (depth * depth);
    let mut ties = Vec::new();
    for i in 0..cells {
        for j in 0..cells {
            for (px, wx) in RULE {
                for (py, wy) in RULE {
                    let x = corner[0] + (i as f64 + px) * size;
                    let y = corner[1] + (j as f64 + py) * size;
                    let k = per_area * wx * wy * size * size;
                    ties.push(Tie {
                        a: find_a(x, y),
                        b: find_b(x, y),
                        stiffness: Stiffness::uniform(k),
                    });
                }
            }
        }
    }
    ties
}

/// A uniform shear and pull on the right end of a bar made of `across` rows.
pub fn pull_end(
    solver: &Solver,
    loads: &mut Loads,
    along: usize,
    across: usize,
    traction: [f64; 2],
) {
    for j in 0..across {
        loads
            .traction(
                solver.model(),
                (along - 1) * across + j,
                Side::Right,
                |_| traction,
            )
            .unwrap();
    }
}
