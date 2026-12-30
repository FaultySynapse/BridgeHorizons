//! On which side of its line a member's material lies.

use serde::{Deserialize, Serialize};

/// Where a member's height goes, seen along the line from its first point to its last. For one that
/// is drawn from left to right, left is above. It keeps its side when it is turned or bent.
///
/// PLACEHOLDER: how the player should see this on an upright member is open (#170).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Placement {
    /// Half on each side.
    #[default]
    Centred,
    Left,
    Right,
}

impl Placement {
    /// The share of the height on one side of the line: 1 for the left and -1 for the right.
    pub(crate) fn share(self, side: f64) -> f64 {
        (1.0 + side * self.offset()) / 2.0
    }

    /// How many half heights the middle of the material is to the left of the line.
    pub(crate) fn offset(self) -> f64 {
        match self {
            Self::Centred => 0.0,
            Self::Left => 1.0,
            Self::Right => -1.0,
        }
    }
}
