use serde::{Deserialize, Serialize};

use crate::{Member, Supply};

/// What a scenario puts in place before the player builds, and what can be had there. The player cannot
/// change it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Site {
    pub anchors: Vec<Anchor>,
    #[serde(default)]
    pub supply: Supply,
}

/// A part of the ground that members can rest on or be built into.
///
/// Its right-hand edge, which is the underside of one drawn from left to right, is held completely
/// still, as if rock began there.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    pub body: Member,
    /// The end where more of the same ground follows, which keeps it from moving that way.
    #[serde(default)]
    pub goes_on: Option<End>,
}

/// An end of a body, in the order of its stations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum End {
    Start,
    End,
}
