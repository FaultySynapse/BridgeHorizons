//! The player's design (members, materials) and the rules that apply to it (cost).
//!
//! This crate must not depend on analysis, rendering or UI.
//! Units are SI. The design plane is x right, y up.

mod cost;
mod error;
mod material;
mod member;

pub use cost::structure_cost;
pub use error::ModelError;
pub use material::{Material, MaterialId};
pub use member::{Member, Point, Station, Structure};
