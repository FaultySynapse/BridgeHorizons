use serde::{Deserialize, Serialize};

use crate::Member;

/// What a scenario puts in place before the player builds. The player cannot change it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Site {
    pub anchors: Vec<Anchor>,
}

/// A part of the ground that members can rest on or be built into.
///
/// PLACEHOLDER: its right-hand edge, which is the underside of one drawn from left to right, is
/// held completely still. Softer ground needs other ways to hold it, and materials of its own.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Anchor {
    pub body: Member,
}
