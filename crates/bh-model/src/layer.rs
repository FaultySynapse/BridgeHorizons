//! Layers of ground: members whose height is measured straight up, so that they fit onto each other and
//! end side by side whatever their slope.

use crate::outline::{EdgePoint, Outline, Strip};
use crate::{CurveType, Member, ModelError, Point, Station};

/// The top and the bottom of a layer, with points straight above each other.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Layer {
    top: Vec<Point>,
    bottom: Vec<Point>,
}

impl Layer {
    /// `None` if the member is not a layer.
    pub(crate) fn new(member: &Member) -> Option<Self> {
        let edge = |side: f64| {
            let point = |s: &Station| s.position + Point { x: 0.0, y: 1.0 } * (side * s.height);
            member.stations.iter().map(point).collect()
        };
        (member.curve == CurveType::Layer).then(|| Self {
            top: edge(0.5),
            bottom: edge(-0.5),
        })
    }

    /// Clockwise from the start of its top.
    pub(crate) fn outline(&self) -> Result<Outline, ModelError> {
        let boundary: Vec<Point> =
            (self.top.iter().chain(self.bottom.iter().rev()).copied()).collect();
        if !boundary.iter().all(|p| p.is_finite()) {
            return Err(ModelError::NonFinitePosition);
        }
        Ok(Outline {
            boundary,
            holes: Vec::new(),
        })
    }

    /// One strip from end to end, measured along the horizontal.
    pub(crate) fn strip(&self) -> Strip {
        let from = self.top[0].x;
        let edge = |points: &[Point]| -> Vec<EdgePoint> {
            (points.iter())
                .map(|&position| EdgePoint {
                    along: position.x - from,
                    position,
                })
                .collect()
        };
        Strip {
            start: 0.0,
            end: self.top[self.top.len() - 1].x - from,
            left: edge(&self.top),
            right: edge(&self.bottom),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MaterialId, Placement};

    /// From points as x, top and bottom.
    fn layer(points: &[(f64, f64, f64)]) -> Member {
        Member {
            road: false,
            placement: Placement::default(),
            material: MaterialId::Soil,
            curve: CurveType::Layer,
            stations: (points.iter())
                .map(|&(x, top, bottom)| Station {
                    position: Point {
                        x,
                        y: f64::midpoint(top, bottom),
                    },
                    height: top - bottom,
                })
                .collect(),
        }
    }

    #[test]
    fn a_layer_goes_through_the_points_of_its_top_and_its_bottom() {
        // Steep, so that heights square to its line would end elsewhere.
        let hill = layer(&[(0.0, 0.0, -4.0), (5.0, 4.0, -3.0), (12.0, 1.0, -3.0)]);
        let expected = [
            (0.0, 0.0),
            (5.0, 4.0),
            (12.0, 1.0),
            (12.0, -3.0),
            (5.0, -3.0),
            (0.0, -4.0),
        ];
        let boundary = hill.outline().unwrap().boundary;
        assert_eq!(boundary.len(), expected.len());
        for (p, (x, y)) in boundary.iter().zip(expected) {
            assert!((*p - Point { x, y }).length() < 1e-12, "{p:?}");
        }
        // Two trapezia.
        assert!((hill.area().unwrap() - (27.5 + 38.5)).abs() < 1e-12);
        let strips = hill.strips().unwrap();
        assert_eq!(strips.len(), 1);
        assert_eq!((strips[0].start, strips[0].end), (0.0, 12.0));
    }

    #[test]
    fn a_layer_has_to_go_to_the_right() {
        for points in [
            [(0.0, 0.0, -4.0), (0.0, 1.0, -4.0)],
            [(3.0, 0.0, -4.0), (0.0, 0.0, -4.0)],
        ] {
            assert_eq!(
                layer(&points).outline(),
                Err(ModelError::LayerTurnsBack),
                "{points:?}"
            );
        }
        assert_eq!(
            layer(&[(0.0, 0.0, -4.0)]).outline(),
            Err(ModelError::TooFewStations)
        );
    }
}
