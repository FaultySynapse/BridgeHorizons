use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FeaError {
    /// An element, tie, support or load refers to something that does not exist.
    MissingReference,
    /// A coordinate, load, thickness or stiffness is not usable.
    InvalidNumber,
    /// The element is folded or turned inside out, so it has no valid area.
    InvertedElement { element: usize },
    /// No element uses this node.
    UnusedNode { node: usize },
    /// The structure, or a part of it, can move without being resisted.
    Unstable {
        /// A node on the part that is free to move.
        node: usize,
    },
    /// Held properly, but so flexible, usually by being very slender, that rounding would swamp the answer.
    TooFlexible {
        /// A node on the part at fault.
        node: usize,
    },
}

impl fmt::Display for FeaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingReference => f.write_str("reference to a node or element that is missing"),
            Self::InvalidNumber => f.write_str("a number is not finite or out of range"),
            Self::InvertedElement { element } => write!(f, "element {element} is inverted"),
            Self::UnusedNode { node } => write!(f, "node {node} belongs to no element"),
            Self::Unstable { node } => write!(f, "the structure can move freely at node {node}"),
            Self::TooFlexible { node } => {
                write!(f, "too flexible at node {node} to analyse accurately")
            }
        }
    }
}

impl std::error::Error for FeaError {}
