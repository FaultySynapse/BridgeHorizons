//! Looks for the cheapest designs that pass a scenario, to set budgets by what can be done.
//!
//! It draws as a player would, on the grid and with the steps of thickness that the game has, and runs
//! every design through the same test. `docs/tech/optimizer.md` explains how, and how far to trust it.

mod aim;
mod brief;
mod guard;
mod moves;
mod parallel;
mod random;
mod screen;
mod search;
mod starts;
mod tester;

pub use aim::{Aim, aims};
pub use brief::{Brief, Stock};
pub use guard::hide_guarded_panics;
pub use search::{Effort, Finds, search};
pub use tester::{Tried, try_design};
