//! Finite element analysis for 2D solids.
//!
//! This crate must not depend on game concepts such as members, joints or cost.
//! Units are SI: metres, newtons, pascals.
//!
//! The method, and why it was chosen, is in `docs/tech/analysis.md`. In use:
//! build a [`Model`], turn it into a [`Solver`] once, then solve any number of [`Loads`].

mod elasticity;
mod element;
mod error;
mod ldl;
mod loads;
mod mesh;
mod model;
mod solver;
mod stability;

pub use elasticity::{ElasticityError, IsotropicElastic, Strain, Stress};
pub use element::Side;
pub use error::FeaError;
pub use loads::Loads;
pub use mesh::{Element, Mesh};
pub use model::{Axis, MaterialPoint, Model, Section, Stiffness, Tie};
pub use solver::{Solution, Solver};

/// A position, displacement, force or traction in the plane: x right, y up.
pub type Vec2 = [f64; 2];
