use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModelError {
    TooFewStations,
    /// A circle has a centre and nothing else.
    NotOneCentre,
    /// A preset shape has an axis with two ends and nothing else.
    NotTwoEnds,
    /// A preset shape has one height, which both of its ends must have.
    UnevenShape,
    NonFinitePosition,
    CoincidentStations,
    /// The points of a layer of ground go from left to right.
    LayerTurnsBack,
    InvalidHeight,
    InvalidWidth,
    /// The centreline turns back on itself too abruptly to follow. `station` is the nearest index.
    BendTooTight {
        station: usize,
    },
}

impl fmt::Display for ModelError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::BendTooTight { station } => {
                let point = station + 1;
                return write!(f, "the curve turns back too sharply near point {point}");
            }
            Self::TooFewStations => "a member needs at least two points",
            Self::NotOneCentre => "a circle needs exactly one point",
            Self::NotTwoEnds => "a shape needs exactly two points",
            Self::UnevenShape => "a shape needs the same height at both points",
            Self::NonFinitePosition => "a member point has an invalid position",
            Self::CoincidentStations => "neighbouring member points must not coincide",
            Self::LayerTurnsBack => "a layer of ground has to go from left to right",
            Self::InvalidHeight => "member height must be positive and finite",
            Self::InvalidWidth => "structure width must be positive and finite",
        })
    }
}

impl std::error::Error for ModelError {}
