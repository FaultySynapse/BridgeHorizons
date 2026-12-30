use serde::{Deserialize, Serialize};

use crate::Point;

/// Something heavy that the player puts on the structure to see what it does. It stands on the
/// surface nearest to its position, straight above or below.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TestLoad {
    pub position: Point,
    /// Kilograms.
    pub mass: f64,
}
