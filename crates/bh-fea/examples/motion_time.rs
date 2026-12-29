//! Times structures in motion. Results are in `docs/tech/collapse.md`. Run it as in
//! `solve_time.rs`.

#[path = "../tests/support/mod.rs"]
mod support;

use std::time::Instant;

use bh_fea::{Loads, Model, Motion};
use support::*;

const DENSITY: f64 = 7850.0;
const STEPS_PER_SECOND: usize = 120;
const SECONDS: usize = 2;

fn weight(model: &Model) -> Loads {
    let mut loads = Loads::new(model);
    loads.body(model, |_| [0.0, -DENSITY * 9.81]).unwrap();
    loads
}

/// Runs the motion and prints the time taken for each second of it.
fn run(motion: &mut Motion, load: impl Fn(f64) -> Loads) {
    let (before, start) = (motion.work(), Instant::now());
    let steps = SECONDS * STEPS_PER_SECOND;
    for i in 1..=steps {
        let loads = load(i as f64 / steps as f64);
        motion.step(&loads, 1.0 / STEPS_PER_SECOND as f64).unwrap();
    }
    let elapsed = start.elapsed().as_secs_f64() * 1e3 / SECONDS as f64;
    let after = motion.work();
    print!(
        "  {elapsed:7.0}  {:13.2}",
        (after.factorisations - before.factorisations) as f64 / steps as f64
    );
}

fn main() {
    println!("                   standing                  swinging");
    println!("members  unknowns  ms per s  factors/step   ms per s  factors/step");
    for posts in [3, 11, 28] {
        let mut model = frame(posts, 2);
        let own = weight(&model);
        let mut standing = Motion::new(model.clone(), &[DENSITY], 0.002).unwrap();
        standing.rest(&own).unwrap();
        print!("{:7}  {:8}", posts + 2, standing.unknowns());
        // A heavy load crosses from one end to the other.
        run(&mut standing, |share| {
            let mut loads = own.clone();
            let at = on_top(FRAME_SPAN, 2 * FRAME_SPAN as usize, 2, share * FRAME_SPAN);
            loads.point(&model, at, [0.0, -5e5]).unwrap();
            loads
        });
        // Without its right support, all of it turns at once.
        model.supports.pop();
        let mut swinging = Motion::new(model, &[DENSITY], 0.002).unwrap();
        run(&mut swinging, |_| own.clone());
        println!();
    }
}
