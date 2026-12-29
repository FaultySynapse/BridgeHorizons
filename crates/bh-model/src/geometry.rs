//! Plane geometry shared by the rest of the crate.

use std::ops::{Add, Mul, Sub};

use serde::{Deserialize, Serialize};

/// A position in the design plane in metres, or a vector between two of them.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Add for Point {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Self {
            x: self.x + o.x,
            y: self.y + o.y,
        }
    }
}

impl Sub for Point {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Self {
            x: self.x - o.x,
            y: self.y - o.y,
        }
    }
}

impl Mul<f64> for Point {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self {
            x: self.x * k,
            y: self.y * k,
        }
    }
}

impl Point {
    pub(crate) fn dot(self, o: Self) -> f64 {
        self.x * o.x + self.y * o.y
    }

    /// Positive when `o` points to the left of `self`.
    pub(crate) fn cross(self, o: Self) -> f64 {
        self.x * o.y - self.y * o.x
    }

    pub(crate) fn length(self) -> f64 {
        self.x.hypot(self.y)
    }

    pub(crate) fn unit(self) -> Option<Self> {
        let length = self.length();
        (length > 0.0).then(|| Self {
            x: self.x / length,
            y: self.y / length,
        })
    }

    /// Rotated a quarter turn to the left.
    pub(crate) fn left(self) -> Self {
        Self {
            x: -self.y,
            y: self.x,
        }
    }

    /// Unsigned angle between two vectors, from 0 to π.
    pub(crate) fn angle_to(self, o: Self) -> f64 {
        self.cross(o).abs().atan2(self.dot(o))
    }

    pub(crate) fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }
}

pub(crate) fn polygon_area(polygon: &[Point]) -> f64 {
    let Some(&origin) = polygon.first() else {
        return 0.0;
    };
    let twice_signed: f64 = polygon
        .windows(2)
        .map(|w| (w[0] - origin).cross(w[1] - origin))
        .sum();
    twice_signed.abs() / 2.0
}

/// Whether any two edges of a closed polygon meet, other than neighbours at their shared corner.
///
/// Edges are visited from left to right, so that each is compared only with those it may reach.
pub(crate) fn crosses_itself(polygon: &[Point]) -> bool {
    let n = polygon.len();
    let edge = |i: usize| (polygon[i], polygon[(i + 1) % n]);
    let left = |i: usize| edge(i).0.x.min(edge(i).1.x);
    let right = |i: usize| edge(i).0.x.max(edge(i).1.x);
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| left(i).total_cmp(&left(j)));
    order.iter().enumerate().any(|(rank, &i)| {
        order[rank + 1..]
            .iter()
            .take_while(|&&j| left(j) <= right(i))
            .filter(|&&j| (i + 1) % n != j && (j + 1) % n != i)
            .any(|&j| segments_meet(edge(i), edge(j)))
    })
}

fn segments_meet((a, b): (Point, Point), (c, d): (Point, Point)) -> bool {
    let apart = |a: f64, b: f64, c: f64, d: f64| a.max(b) < c.min(d) || c.max(d) < a.min(b);
    if apart(a.x, b.x, c.x, d.x) || apart(a.y, b.y, c.y, d.y) {
        return false;
    }
    let splits = |a: Point, b: Point, c: Point, d: Point| {
        let (p, q) = ((b - a).cross(c - a), (b - a).cross(d - a));
        !(p > 0.0 && q > 0.0 || p < 0.0 && q < 0.0)
    };
    splits(a, b, c, d) && splits(c, d, a, b)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn polygon(points: &[(f64, f64)]) -> Vec<Point> {
        points.iter().map(|&(x, y)| Point { x, y }).collect()
    }

    #[test]
    fn area_does_not_depend_on_direction_or_position() {
        let mut l = polygon(&[
            (100.0, 100.0),
            (103.0, 100.0),
            (103.0, 101.0),
            (101.0, 101.0),
            (101.0, 102.0),
            (100.0, 102.0),
        ]);
        assert!((polygon_area(&l) - 4.0).abs() < 1e-12);
        l.reverse();
        assert!((polygon_area(&l) - 4.0).abs() < 1e-12);
    }

    #[test]
    fn finds_crossing_and_touching_edges_only() {
        let square = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
        let bow_tie = [(0.0, 0.0), (1.0, 1.0), (1.0, 0.0), (0.0, 1.0)];
        let touching = [(0.0, 0.0), (2.0, 0.0), (2.0, 1.0), (1.0, 0.0), (0.0, 1.0)];
        assert!(!crosses_itself(&polygon(&square)));
        assert!(!crosses_itself(&polygon(&square[..3])));
        assert!(crosses_itself(&polygon(&bow_tie)));
        assert!(crosses_itself(&polygon(&touching)));
    }
}
