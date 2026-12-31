//! How a member's centreline runs between the points the player placed.

use serde::{Deserialize, Serialize};

use crate::geometry::Point;

/// To add a type, add a variant and give its pieces in [`CurveType::pieces`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CurveType {
    /// Straight lines with a corner at each point.
    Straight,
    /// Passes through every point without corners. Points on a circle give a circular arc,
    /// unless a piece spans more than about half of it.
    Smooth,
    /// A disc around its only point, which is as wide as the height there. What it goes through
    /// slides around it.
    Circle,
    /// The rest are preset [shapes](crate::Shape). Each fills the box around the line between its only
    /// two points, which is as wide as the height at both. A rectangle is a straight member.
    Oval,
    /// Its point is at the end, and the side across from that at the start.
    Triangle,
    /// Has a corner at each end.
    Hexagon,
    /// Has a side across each end.
    Octagon,
    /// Only the ground is one. Straight between its points, which go from left to right, with the height
    /// at each measured straight up.
    Layer,
}

/// A cubic Bézier curve from one station to the next.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Piece([Point; 4]);

impl CurveType {
    /// One piece per pair of neighbouring points. Needs two or more points, neighbours distinct. A
    /// circle, a preset shape and a layer have none.
    pub(crate) fn pieces(self, points: &[Point]) -> Vec<Piece> {
        let chords: Vec<Point> = points.windows(2).map(|w| w[1] - w[0]).collect();
        match self {
            Self::Straight => (points.windows(2).zip(&chords))
                .map(|(w, &chord)| Piece::new(w[0], w[1], chord, chord))
                .collect(),
            Self::Circle
            | Self::Oval
            | Self::Triangle
            | Self::Hexagon
            | Self::Octagon
            | Self::Layer => Vec::new(),
            Self::Smooth => {
                let tangents = smooth_tangents(&chords);
                (points.windows(2).zip(tangents.windows(2)))
                    .map(|(w, t)| Piece::new(w[0], w[1], t[0], t[1]))
                    .collect()
            }
        }
    }
}

/// Directions at each point: that of the circle through the point and its two neighbours.
/// Each end takes the direction that makes its piece a symmetric arc.
fn smooth_tangents(chords: &[Point]) -> Vec<Point> {
    let inner: Vec<Point> = chords
        .windows(2)
        .map(|w| {
            let (a, b) = (w[0].length(), w[1].length());
            let sum = w[0] * (b / a) + w[1] * (a / b);
            // An exact reversal has no such circle. Carrying straight on makes a curve that the
            // outline rejects, unless the points after it open it into a loop.
            sum.unit().unwrap_or(w[0])
        })
        .collect();
    let (Some(&second), Some(&second_last)) = (inner.first(), inner.last()) else {
        return vec![chords[0]; 2];
    };
    let mirror = |tangent: Point, chord: Point| {
        let axis = chord * (1.0 / chord.length());
        axis * (2.0 * tangent.dot(axis)) - tangent
    };
    let first = mirror(second, chords[0]);
    let last = mirror(second_last, chords[chords.len() - 1]);
    [vec![first], inner, vec![last]].concat()
}

impl Piece {
    /// Handle lengths are the ones that best fit a circular arc leaving the chord at that angle.
    fn new(start: Point, end: Point, start_direction: Point, end_direction: Point) -> Self {
        let chord = end - start;
        let handle = |direction: Point| {
            let direction = direction.unit().unwrap_or(chord);
            // Beyond a half circle the fit would grow without limit, so hold it there.
            let cosine = (direction.dot(chord) / chord.length()).max(0.0);
            direction * (2.0 * chord.length() / (3.0 * (1.0 + cosine)))
        };
        Self([
            start,
            start + handle(start_direction),
            end - handle(end_direction),
            end,
        ])
    }

    pub(crate) fn position(&self, t: f64) -> Point {
        let Self([a, b, c, d]) = *self;
        let u = 1.0 - t;
        a * (u * u * u) + b * (3.0 * u * u * t) + c * (3.0 * u * t * t) + d * (t * t * t)
    }

    /// Unit vector along the curve.
    pub(crate) fn direction(&self, t: f64) -> Point {
        let Self([a, b, c, d]) = *self;
        let u = 1.0 - t;
        let velocity = (b - a) * (u * u) + (c - b) * (2.0 * u * t) + (d - c) * (t * t);
        velocity
            .unit()
            .or((d - a).unit())
            .expect("neighbouring stations differ")
    }

    /// One over the radius of the curve, positive when it turns left.
    pub(crate) fn curvature(&self, t: f64) -> f64 {
        let Self([a, b, c, d]) = *self;
        let u = 1.0 - t;
        let velocity = ((b - a) * (u * u) + (c - b) * (2.0 * u * t) + (d - c) * (t * t)) * 3.0;
        let acceleration = ((c - b * 2.0 + a) * u + (d - c * 2.0 + b) * t) * 6.0;
        let turning = velocity.cross(acceleration);
        if turning == 0.0 {
            return 0.0;
        }
        turning / velocity.length().powi(3)
    }

    /// Upper bound on how far the direction turns along the piece, in radians.
    pub(crate) fn turning(&self) -> f64 {
        let Self([a, b, c, d]) = *self;
        (b - a).angle_to(c - b) + (c - b).angle_to(d - c)
    }

    /// Upper bound on the piece's length.
    pub(crate) fn max_length(&self) -> f64 {
        let Self([a, b, c, d]) = *self;
        (b - a).length() + (c - b).length() + (d - c).length()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on_circle(radius: f64, degrees: &[f64]) -> Vec<Point> {
        degrees
            .iter()
            .map(|d| {
                let (sin, cos) = d.to_radians().sin_cos();
                Point {
                    x: radius * cos,
                    y: radius * sin,
                }
            })
            .collect()
    }

    #[test]
    fn smooth_curve_through_points_on_a_circle_is_that_circle() {
        // Unevenly spaced, with pieces of up to 90 degrees.
        let points = on_circle(10.0, &[170.0, 140.0, 50.0, 10.0]);
        for piece in CurveType::Smooth.pieces(&points) {
            for i in 0..=20 {
                let t = f64::from(i) / 20.0;
                let (position, direction) = (piece.position(t), piece.direction(t));
                assert!((position.length() - 10.0).abs() < 10.0 * 3e-4);
                assert!((piece.curvature(t) + 0.1).abs() < 0.1 * 0.03);
                assert!(position.unit().unwrap().dot(direction).abs() < 2e-3);
            }
        }
    }

    #[test]
    fn smooth_curve_passes_through_points_without_corners() {
        let points =
            [(0.0, 0.0), (4.0, 3.0), (5.0, -1.0), (12.0, 0.0)].map(|(x, y)| Point { x, y });
        let pieces = CurveType::Smooth.pieces(&points);
        for (i, piece) in pieces.iter().enumerate() {
            assert!((piece.position(0.0) - points[i]).length() < 1e-12);
            assert!((piece.position(1.0) - points[i + 1]).length() < 1e-12);
        }
        for w in pieces.windows(2) {
            assert!(w[0].direction(1.0).angle_to(w[1].direction(0.0)) < 1e-12);
        }
    }

    #[test]
    fn smooth_curve_through_points_in_line_is_straight() {
        let points = [(0.0, 0.0), (1.0, 2.0), (4.0, 8.0)].map(|(x, y)| Point { x, y });
        for piece in CurveType::Smooth.pieces(&points) {
            assert!(piece.turning() < 1e-12);
        }
    }
}
