//! Space that a structure has to leave open.

use serde::{Deserialize, Serialize};

use crate::geometry::{intersection, polygon_area};
use crate::{Outline, Point};

/// Material that overlaps by no more than this many square metres only touches.
const TOUCHING: f64 = 1e-4;

/// What has to get past the structure. The simulation knows nothing of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Passing {
    Ships,
    Boats,
    Traffic,
    Planes,
}

/// An upright rectangle in the design plane, in metres.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Area {
    pub left: f64,
    pub right: f64,
    pub bottom: f64,
    pub top: f64,
}

impl Area {
    /// Whether it has a size.
    pub fn is_usable(&self) -> bool {
        let sides = [self.left, self.right, self.bottom, self.top];
        sides.iter().all(|v| v.is_finite()) && self.left < self.right && self.bottom < self.top
    }

    /// Whether any material lies inside. It may touch the edges.
    pub fn is_blocked_by(&self, outline: &Outline) -> bool {
        let (low, high) = outline.bounds();
        if high.x <= self.left || low.x >= self.right || high.y <= self.bottom || low.y >= self.top
        {
            return false;
        }
        let corners = [
            (self.left, self.bottom),
            (self.right, self.bottom),
            (self.right, self.top),
            (self.left, self.top),
        ]
        .map(|(x, y)| Point { x, y });
        let shared = intersection(outline.rings(), std::iter::once(&corners[..]));
        let area = |piece: &Vec<Vec<Point>>| {
            let mut rings = piece.iter().map(|ring| polygon_area(ring));
            rings.next().unwrap_or(0.0) - rings.sum::<f64>()
        };
        shared.iter().map(area).sum::<f64>() > TOUCHING
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CurveType, MaterialId, Member, Placement, Station};

    const CHANNEL: Area = Area {
        left: -5.0,
        right: 5.0,
        bottom: -10.0,
        top: -1.0,
    };

    fn beam(from: (f64, f64), to: (f64, f64)) -> Outline {
        let stations = [from, to].map(|(x, y)| Station {
            position: Point { x, y },
            height: 1.0,
        });
        Member {
            material: MaterialId::Timber,
            curve: CurveType::Straight,
            stations: stations.to_vec(),
            road: false,
            placement: Placement::Centred,
        }
        .outline()
        .unwrap()
    }

    #[test]
    fn a_beam_may_lie_on_the_edge_but_not_past_it() {
        assert!(!CHANNEL.is_blocked_by(&beam((-9.0, -0.5), (9.0, -0.5))));
        assert!(CHANNEL.is_blocked_by(&beam((-9.0, -0.55), (9.0, -0.55))));
        // A post beside it.
        assert!(!CHANNEL.is_blocked_by(&beam((5.5, -9.0), (5.5, 0.0))));
        assert!(CHANNEL.is_blocked_by(&beam((5.4, -9.0), (5.4, 0.0))));
    }

    #[test]
    fn a_slanted_beam_past_a_corner_is_not_in_the_way() {
        // The box around it takes in the corner, but the beam does not.
        assert!(!CHANNEL.is_blocked_by(&beam((3.0, 3.0), (9.0, -4.0))));
        assert!(CHANNEL.is_blocked_by(&beam((2.0, 2.0), (7.0, -5.0))));
    }

    #[test]
    fn a_beam_right_through_or_all_inside_is_in_the_way() {
        assert!(CHANNEL.is_blocked_by(&beam((-9.0, -5.0), (9.0, -5.0))));
        assert!(CHANNEL.is_blocked_by(&beam((-1.0, -5.0), (1.0, -5.0))));
    }

    #[test]
    fn an_area_needs_a_size() {
        assert!(CHANNEL.is_usable());
        let (left, top) = (5.0, f64::NAN);
        assert!(!Area { left, ..CHANNEL }.is_usable());
        assert!(!Area { top, ..CHANNEL }.is_usable());
    }
}
