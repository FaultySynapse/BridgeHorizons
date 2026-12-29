//! Joins the design in `bh-model` to the solver in `bh-fea`, so that neither knows the other.
//!
//! Each member is meshed on its own along its length, tied to the others where they overlap,
//! and held where it meets the ground. `docs/tech/analysis.md` explains why.

mod analysis;
mod error;
mod join;
mod loads;
mod results;
mod sweep;

pub use analysis::{Analysis, Loaded, Standing};
pub use error::SimError;
pub use results::{AnalysisMesh, AnalysisResult};
