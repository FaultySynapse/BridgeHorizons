use serde::{Deserialize, Serialize};

use crate::{MaterialId, ModelError};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// A point the player placed, with the member's height there.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Station {
    pub position: Point,
    /// Size across the member's centreline, in the design plane.
    pub height: f64,
}

/// PLACEHOLDER: stations are joined by straight segments until curve types exist.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Member {
    pub material: MaterialId,
    pub stations: Vec<Station>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Structure {
    pub members: Vec<Member>,
}

impl Member {
    pub fn validate(&self) -> Result<(), ModelError> {
        if self.stations.len() < 2 {
            return Err(ModelError::TooFewStations);
        }
        for s in &self.stations {
            if !(s.position.x.is_finite() && s.position.y.is_finite()) {
                return Err(ModelError::NonFinitePosition);
            }
            if !(s.height.is_finite() && s.height > 0.0) {
                return Err(ModelError::InvalidHeight);
            }
        }
        if self
            .stations
            .windows(2)
            .any(|w| w[0].position == w[1].position)
        {
            return Err(ModelError::CoincidentStations);
        }
        Ok(())
    }

    /// Closed outline in the design plane: upper edge first, then the lower edge back.
    ///
    /// This is the single source of a member's shape for cost, analysis and rendering.
    /// PLACEHOLDER: exact for straight members, but sharp bends are not mitred.
    pub fn outline(&self) -> Result<Vec<Point>, ModelError> {
        self.validate()?;
        let last = self.stations.len() - 1;
        let edge = |i: usize, side: f64| {
            let Station { position, height } = self.stations[i];
            let before = (i > 0).then(|| self.direction(i - 1));
            let after = (i < last).then(|| self.direction(i));
            let (tx, ty) = mean_direction(before, after);
            let offset = side * height / 2.0;
            Point {
                x: position.x - ty * offset,
                y: position.y + tx * offset,
            }
        };
        let upper = (0..=last).map(|i| edge(i, 1.0));
        let lower = (0..=last).rev().map(|i| edge(i, -1.0));
        Ok(upper.chain(lower).collect())
    }

    /// Area in the design plane, in m².
    pub fn area(&self) -> Result<f64, ModelError> {
        let outline = self.outline()?;
        let twice_signed: f64 = outline
            .iter()
            .zip(outline.iter().cycle().skip(1))
            .map(|(a, b)| a.x * b.y - b.x * a.y)
            .sum();
        Ok(twice_signed.abs() / 2.0)
    }

    /// Unit vector along the segment that starts at station `i`.
    fn direction(&self, i: usize) -> (f64, f64) {
        let (a, b) = (self.stations[i].position, self.stations[i + 1].position);
        normalize(b.x - a.x, b.y - a.y).expect("validated: neighbouring stations differ")
    }
}

fn mean_direction(before: Option<(f64, f64)>, after: Option<(f64, f64)>) -> (f64, f64) {
    match (before, after) {
        // A full reversal has no mean direction, so keep the incoming one.
        (Some(a), Some(b)) => normalize(a.0 + b.0, a.1 + b.1).unwrap_or(a),
        (Some(d), None) | (None, Some(d)) => d,
        (None, None) => unreachable!("validated: at least two stations"),
    }
}

fn normalize(x: f64, y: f64) -> Option<(f64, f64)> {
    let length = x.hypot(y);
    (length > 0.0).then(|| (x / length, y / length))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(points: &[(f64, f64, f64)]) -> Member {
        Member {
            material: MaterialId::Steel,
            stations: points
                .iter()
                .map(|&(x, y, height)| Station {
                    position: Point { x, y },
                    height,
                })
                .collect(),
        }
    }

    #[test]
    fn straight_member_outline_is_a_rectangle() {
        let outline = member(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0)])
            .outline()
            .unwrap();
        let expected = [(0.0, 1.0), (10.0, 1.0), (10.0, -1.0), (0.0, -1.0)];
        assert_eq!(outline, expected.map(|(x, y)| Point { x, y }));
    }

    #[test]
    fn area_matches_length_times_mean_height_at_any_angle() {
        let tapered = member(&[(1.0, 1.0, 1.0), (4.0, 5.0, 3.0)]);
        assert!((tapered.area().unwrap() - 5.0 * 2.0).abs() < 1e-12);
    }

    #[test]
    fn corner_is_offset_along_the_bisector() {
        let outline = member(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, 10.0, 2.0)])
            .outline()
            .unwrap();
        let d = 0.5f64.sqrt();
        let expected = [
            (0.0, 1.0),
            (10.0 - d, d),
            (9.0, 10.0),
            (11.0, 10.0),
            (10.0 + d, -d),
            (0.0, -1.0),
        ];
        assert_eq!(outline.len(), expected.len());
        for (point, (x, y)) in outline.iter().zip(expected) {
            assert!((point.x - x).abs() < 1e-12 && (point.y - y).abs() < 1e-12);
        }
    }

    #[test]
    fn full_reversal_still_gives_a_finite_outline() {
        let outline = member(&[(0.0, 0.0, 1.0), (5.0, 0.0, 1.0), (1.0, 0.0, 1.0)])
            .outline()
            .unwrap();
        assert!(outline.iter().all(|p| p.x.is_finite() && p.y.is_finite()));
    }

    #[test]
    fn rejects_invalid_members() {
        let cases = [
            (member(&[(0.0, 0.0, 1.0)]), ModelError::TooFewStations),
            (
                member(&[(0.0, 0.0, 1.0), (0.0, 0.0, 1.0)]),
                ModelError::CoincidentStations,
            ),
            (
                member(&[(0.0, 0.0, 0.0), (1.0, 0.0, 1.0)]),
                ModelError::InvalidHeight,
            ),
            (
                member(&[(f64::NAN, 0.0, 1.0), (1.0, 0.0, 1.0)]),
                ModelError::NonFinitePosition,
            ),
        ];
        for (member, error) in cases {
            assert_eq!(member.outline(), Err(error));
        }
    }
}
