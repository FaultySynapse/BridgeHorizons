use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModelError {
    TooFewStations,
    NonFinitePosition,
    CoincidentStations,
    InvalidHeight,
    InvalidWidth,
}

impl fmt::Display for ModelError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::TooFewStations => "a member needs at least two points",
            Self::NonFinitePosition => "a member point has an invalid position",
            Self::CoincidentStations => "neighbouring member points must not coincide",
            Self::InvalidHeight => "member height must be positive and finite",
            Self::InvalidWidth => "structure width must be positive and finite",
        })
    }
}

impl std::error::Error for ModelError {}
