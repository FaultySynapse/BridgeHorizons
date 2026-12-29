//! Plane geometry shared by the rest of the crate.

use std::ops::{Add, Mul, Sub};

use i_overlay::core::fill_rule::FillRule;
use i_overlay::core::overlay::Overlay;
use i_overlay::core::overlay_rule::OverlayRule;
use i_overlay::i_float::int::point::IntPoint;
use i_overlay::i_shape::int::shape::IntShapes;
use serde::{Deserialize, Serialize};

/// Steps from the origin to the furthest point when shapes are merged. A structure a kilometre away
/// is still placed to a billionth of a metre, and areas fit easily in the 128 bits used for them.
const GRID: f64 = (1u64 << 40) as f64;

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

/// Everything covered by triangles, as an outer ring followed by its holes. The triangles must be
/// connected along their edges, may overlap, and can run either way round. Holes smaller than
/// `smallest_hole` are filled in. Empty if nothing is covered.
pub(crate) fn union(triangles: &[[Point; 3]], smallest_hole: f64) -> Vec<Vec<Point>> {
    let size =
        (triangles.iter().flatten()).fold(0.0, |size: f64, p| size.max(p.x.abs()).max(p.y.abs()));
    if !(size > 0.0 && size.is_finite()) {
        return Vec::new();
    }
    let scale = GRID / size;
    let snapped: IntShapes<i64> = triangles
        .iter()
        .map(|triangle| {
            let snap = |v: f64| (v * scale).round() as i64;
            let [a, b, c] = triangle.map(|p| IntPoint::new(snap(p.x), snap(p.y)));
            // All must run the same way, or opposite ones would cancel out where they overlap.
            let wide = |v: i64| i128::from(v);
            let twice_area = wide(b.x - a.x) * wide(c.y - a.y) - wide(b.y - a.y) * wide(c.x - a.x);
            vec![if twice_area < 0 {
                vec![a, c, b]
            } else {
                vec![a, b, c]
            }]
        })
        .collect();
    let mut largest = Overlay::<i64>::from_subj(&snapped)
        .overlay(OverlayRule::Subject, FillRule::NonZero)
        .into_iter()
        .map(|shape| -> Vec<Vec<Point>> {
            let restore = |p: IntPoint<i64>| Point {
                x: p.x as f64 / scale,
                y: p.y as f64 / scale,
            };
            let ring = |ring: Vec<IntPoint<i64>>| ring.into_iter().map(restore).collect();
            shape.into_iter().map(ring).collect()
        })
        // Rounding can leave specks beside the real shape.
        .max_by(|a, b| polygon_area(&a[0]).total_cmp(&polygon_area(&b[0])))
        .unwrap_or_default();
    let mut is_outer = true;
    largest.retain(|ring| std::mem::take(&mut is_outer) || polygon_area(ring) >= smallest_hole);
    largest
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

    /// A four-sided polygon as two triangles.
    fn halves(p: &[Point]) -> [[Point; 3]; 2] {
        [[p[0], p[1], p[2]], [p[0], p[2], p[3]]]
    }

    #[test]
    fn union_keeps_holes_and_ignores_direction() {
        let bar = |x0: f64, y0: f64, x1: f64, y1: f64| {
            halves(&polygon(&[(x0, y0), (x1, y0), (x1, y1), (x0, y1)]))
        };
        let mut frame = [
            bar(0.0, 0.0, 5.0, 1.0),
            bar(0.0, 0.0, 1.0, 5.0),
            bar(4.0, 0.0, 5.0, 5.0),
            bar(0.0, 4.0, 5.0, 5.0),
        ];
        for reversed in 0..4 {
            frame[reversed][0].reverse();
            let rings = union(&frame.concat(), 1.0);
            let areas: Vec<f64> = rings.iter().map(|r| polygon_area(r)).collect();
            assert_eq!(areas.len(), 2);
            assert!((areas[0] - 25.0).abs() < 1e-9 && (areas[1] - 9.0).abs() < 1e-9);
        }
        assert_eq!(union(&frame.concat(), 9.5).len(), 1);
    }

    #[test]
    fn union_closes_shared_edges_at_any_angle() {
        // A ring cut into sectors that share sloping edges.
        let at = |radius: f64, i: usize| {
            let (sin, cos) = (i as f64 * 0.7).sin_cos();
            Point {
                x: 3.0 + radius * cos,
                y: radius * sin,
            }
        };
        let sectors = |count: usize| -> Vec<[Point; 3]> {
            (0..count)
                .flat_map(|i| halves(&[at(1.0, i), at(1.0, i + 1), at(2.0, i + 1), at(2.0, i)]))
                .collect()
        };
        assert_eq!(union(&sectors(8), 1e-3).len(), 1);
        assert_eq!(union(&sectors(9), 1e-3).len(), 2);
    }
}
