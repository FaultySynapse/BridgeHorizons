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

use bh_fea::{Loads, Solver};
use support::*;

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
                    on_top(FRAME_SPAN, FRAME_SPAN as usize * cells, cells, 17.3),
                    [0.0, -1e5],
                )
                .unwrap();
            let solution = solver.solve(&loads).unwrap();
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
