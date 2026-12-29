//! Times the solver on frames of realistic size. Results are in `docs/tech/analysis.md`.
//!
//! Natively: `cargo run --release -p bh-fea --example solve_time`
//!
//! In WebAssembly, on the engine Chrome uses:
//! ```sh
//! rustup target add wasm32-wasip1
//! cargo build --release -p bh-fea --example solve_time --target wasm32-wasip1
//! node crates/bh-fea/examples/run-wasi.mjs target/wasm32-wasip1/release/examples/solve_time.wasm
//! ```

#[path = "../tests/support/mod.rs"]
mod support;

use std::hint::black_box;
use std::time::Instant;

use bh_fea::{Axis, Loads, MaterialPoint, Mesh, Model, Solver};
use support::*;

const SPAN: f64 = 40.0;
const DROP: f64 = 6.0;

/// Two long beams joined by posts, all 1 m deep and tied where they overlap.
/// `cells` is the number of elements through each member's depth.
fn frame(posts: usize, cells: usize) -> Model {
    let columns = SPAN as usize * cells;
    let post_columns = (DROP as usize + 1) * cells;
    let mut mesh = bar(SPAN, 1.0, columns, cells);
    let lower = Mesh::mapped(columns, cells, 0, |s, t| [SPAN * s, t - 0.5 - DROP]);
    let (_, lower_first) = mesh.append(&lower);

    let locate = |first: usize, columns: usize, s: f64, t: f64| {
        let (a, b) = (s * columns as f64, t * cells as f64);
        let (i, j) = ((a as usize).min(columns - 1), (b as usize).min(cells - 1));
        MaterialPoint {
            element: first + i * cells + j,
            local: [2.0 * (a - i as f64) - 1.0, 2.0 * (b - j as f64) - 1.0],
        }
    };
    let mut ties = Vec::new();
    for post in 0..posts {
        // A little off the grid, so that the meshes do not line up.
        let left = (SPAN - 1.0) * post as f64 / (posts - 1) as f64 * 0.99 + 0.13;
        let (_, first) = mesh.append(&Mesh::mapped(post_columns, cells, 0, |s, t| {
            [left + t, 0.5 - (DROP + 1.0) * s]
        }));
        for (beam_first, y) in [(0, 0.0), (lower_first, -DROP)] {
            ties.extend(tie_square(
                1.0,
                cells,
                [left, y - 0.5],
                |px, py| locate(beam_first, columns, px / SPAN, py - y + 0.5),
                |px, py| locate(first, post_columns, (0.5 - py) / (DROP + 1.0), px - left),
            ));
        }
    }
    let supports = vec![
        (node_at(&mesh, 0.0, 0.0), Axis::X),
        (node_at(&mesh, 0.0, 0.0), Axis::Y),
        (node_at(&mesh, SPAN, 0.0), Axis::Y),
    ];
    Model {
        mesh,
        sections: vec![steel(1.0)],
        supports,
        ties,
    }
}

/// Median time in milliseconds.
fn time<T>(mut run: impl FnMut() -> T) -> f64 {
    let mut times: Vec<f64> = (0..15)
        .map(|_| {
            let start = Instant::now();
            black_box(run());
            start.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    times.sort_by(f64::total_cmp);
    times[times.len() / 2]
}

fn main() {
    println!("members  through depth  elements  unknowns  factor entries  prepare ms  per load ms");
    for (posts, cells) in [(3, 2), (11, 2), (28, 2), (11, 4), (28, 4)] {
        let model = frame(posts, cells);
        let elements = model.mesh.elements.len();
        let solver = Solver::new(model.clone()).unwrap();
        let prepare = time(|| Solver::new(model.clone()).unwrap());
        // One load position, with stress for the whole structure.
        let per_load = time(|| {
            let mut loads = Loads::new(solver.model());
            loads
                .point(
                    solver.model(),
                    on_top(SPAN, SPAN as usize * cells, cells, 17.3),
                    [0.0, -1e5],
                )
                .unwrap();
            let solution = solver.solve(&loads);
            (0..elements)
                .map(|e| solver.nodal_stresses(&solution, e)[0].von_mises())
                .fold(0.0, f64::max)
        });
        println!(
            "{:7}  {cells:13}  {elements:8}  {:8}  {:14}  {prepare:10.2}  {per_load:11.2}",
            posts + 2,
            solver.unknowns(),
            solver.factor_entries(),
        );
    }
}
