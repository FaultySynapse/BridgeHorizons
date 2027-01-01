//! Finite element analysis for 2D solids.
//!
//! This crate must not depend on game concepts such as members, joints or cost.
//! Units are SI: metres, newtons, pascals.
//!
//! The method, and why it was chosen, is in `docs/tech/analysis.md`. In use:
//! build a [`Model`], turn it into a [`Solver`] once, then solve any number of [`Loads`].
//!
//! For structures that move a long way, or in time, step a [`Motion`] instead. See
//! `docs/tech/collapse.md`.

mod bond;
mod contact;
mod crack;
mod elasticity;
mod element;
mod error;
mod fibres;
mod hold;
mod large_movement;
mod ldl;
mod loads;
mod mesh;
mod model;
mod motion;
mod release;
mod shearing;
mod solver;
mod stability;
mod yielding;

pub use bond::{Bond, Spot};
pub use contact::{Contact, Push};
pub use crack::Strength;
pub use elasticity::{ElasticityError, IsotropicElastic, Strain, Stress};
pub use element::Side;
pub use error::FeaError;
pub use hold::{Hold, Slide};
pub use loads::Loads;
pub use mesh::{Element, Mesh};
pub use model::{Axis, Cable, MaterialPoint, Model, Section, Stiffness, Tie};
pub use motion::{Motion, MotionError, Work};
pub use shearing::Shearing;
pub use solver::{Solution, Solver};
pub use yielding::Yielding;

/// A position, displacement, force or traction in the plane: x right, y up.
pub type Vec2 = [f64; 2];

/// `hypot` also handles numbers that are far too large to square, which takes many times longer, above
/// all in WebAssembly. No length or stress here comes near that.
pub(crate) fn length([x, y]: Vec2) -> f64 {
    (x * x + y * y).sqrt()
}
