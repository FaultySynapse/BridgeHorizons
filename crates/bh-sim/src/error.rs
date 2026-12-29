use std::fmt;

use bh_model::ModelError;

/// Why a structure cannot be analysed. Members are named by their index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SimError {
    InvalidWidth,
    /// The member has no possible shape.
    Shape {
        member: usize,
        reason: ModelError,
    },
    /// The member's shape is possible, but too distorted to mesh.
    Unmeshable {
        member: usize,
    },
    /// PLACEHOLDER: the member lies over itself, which would count its material twice (#52).
    LapsItself {
        member: usize,
    },
    /// Nothing holds the member, or not enough to stop it from falling or turning.
    NotHeld {
        member: usize,
    },
    /// The member is held, but too slender for an accurate answer.
    TooSlender {
        member: usize,
    },
    /// So many members overlap that the analysis would run out of memory.
    TooMuchOverlap,
    /// Sizes beyond anything that can be calculated with.
    OutOfRange,
    /// An anchor cannot be used. This is a mistake in the scenario, not the player's.
    Anchor {
        anchor: usize,
    },
}

impl SimError {
    /// The member at fault, if it is one member.
    pub fn member(&self) -> Option<usize> {
        match *self {
            Self::Shape { member, .. }
            | Self::Unmeshable { member }
            | Self::LapsItself { member }
            | Self::NotHeld { member }
            | Self::TooSlender { member } => Some(member),
            Self::InvalidWidth | Self::TooMuchOverlap | Self::OutOfRange | Self::Anchor { .. } => {
                None
            }
        }
    }
}

impl fmt::Display for SimError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Players count from one.
        match self {
            Self::InvalidWidth => ModelError::InvalidWidth.fmt(f),
            Self::Shape { member, reason } => write!(f, "member {}: {reason}", member + 1),
            Self::Unmeshable { member } => {
                write!(f, "member {} bends too sharply to analyse", member + 1)
            }
            Self::LapsItself { member } => {
                write!(
                    f,
                    "member {} overlaps itself, which cannot be analysed yet",
                    member + 1
                )
            }
            Self::NotHeld { member } => write!(f, "nothing holds member {} in place", member + 1),
            Self::TooSlender { member } => {
                write!(f, "member {} is too slender to analyse", member + 1)
            }
            Self::TooMuchOverlap => f.write_str("too many members lie on top of each other"),
            Self::OutOfRange => f.write_str("the structure is too large to analyse"),
            Self::Anchor { anchor } => write!(f, "anchor {} is not usable", anchor + 1),
        }
    }
}

impl std::error::Error for SimError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_member_only_when_one_is_at_fault() {
        let reason = ModelError::CoincidentStations;
        for error in [
            SimError::Shape { member: 3, reason },
            SimError::Unmeshable { member: 3 },
            SimError::LapsItself { member: 3 },
            SimError::NotHeld { member: 3 },
            SimError::TooSlender { member: 3 },
        ] {
            assert_eq!(error.member(), Some(3));
        }
        assert_eq!(SimError::TooMuchOverlap.member(), None);
        assert_eq!(SimError::Anchor { anchor: 3 }.member(), None);
    }
}
