//! Finite element analysis for 2D solids.
//!
//! This crate must not depend on game concepts such as members, joints or cost.
//! Units are SI: metres, newtons, pascals.

mod elasticity;

pub use elasticity::{ElasticityError, IsotropicElastic, Strain, Stress};
