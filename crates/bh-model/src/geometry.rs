//! Plane geometry shared by the rest of the crate.

use std::ops::{Add, Mul, Sub};

use i_overlay::core::fill_rule::FillRule;
use i_overlay::core::overlay::Overlay;
use i_overlay::core::overlay_rule::OverlayRule;
use i_overlay::i_float::int::point::IntPoint;
use i_overlay::i_shape::int::shape::{IntShape, IntShapes};
use serde::{Deserialize, Serialize};

/// Steps from the origin to the furthest point when shapes are merged. A structure a kilometre away
/// is still placed to a billionth of a metre, and areas fit easily in the 128 bits used for them.
const GRID: f64 = (1u64 << 40) as f64;

/// Lines at a smaller angle than this, in radians, run side by side rather than cross.
const SIDE_BY_SIDE: f64 = 0.02;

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
    let Some(snap) = Snap::around(triangles.iter().flatten()) else {
        return Vec::new();
    };
    let snapped: IntShapes<i64> = triangles
        .iter()
        .map(|triangle| {
            let [a, b, c] = triangle.map(|p| snap.point(p));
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
        .map(|shape| snap.restore(shape))
        // Rounding can leave specks beside the real shape.
        .max_by(|a, b| polygon_area(&a[0]).total_cmp(&polygon_area(&b[0])))
        .unwrap_or_default();
    let mut is_outer = true;
    largest.retain(|ring| std::mem::take(&mut is_outer) || polygon_area(ring) >= smallest_hole);
    largest
}

/// What two shapes share, as separate pieces. Each shape and piece is an outer ring and its holes.
/// Pieces can be as small as rounding.
pub(crate) fn intersection<'a>(
    a: impl Iterator<Item = &'a [Point]> + Clone,
    b: impl Iterator<Item = &'a [Point]> + Clone,
) -> Vec<Vec<Vec<Point>>> {
    let Some(snap) = Snap::around(a.clone().chain(b.clone()).flatten()) else {
        return Vec::new();
    };
    let [a, b] = [snap.shape(a), snap.shape(b)];
    // Counts crossings, so it does not matter which way each ring runs.
    Overlay::<i64>::from_subj_and_clip(&a, &b)
        .overlay(OverlayRule::Intersect, FillRule::EvenOdd)
        .into_iter()
        .map(|shape| snap.restore(shape))
        .collect()
}

/// How two sets of shapes are put together.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Combine {
    /// What is in either.
    Either,
    /// What is in both.
    Both,
}

/// Puts two sets of shapes together. Each shape is a list of rings, and those of one set must not
/// overlap each other. The result is a set like that too.
pub(crate) fn combine(
    a: &[Vec<Vec<Point>>],
    b: &[Vec<Vec<Point>>],
    how: Combine,
) -> Vec<Vec<Vec<Point>>> {
    let Some(snap) = Snap::around(a.iter().chain(b).flatten().flatten()) else {
        return Vec::new();
    };
    let [a, b]: [IntShapes<i64>; 2] = [a, b].map(|set| {
        (set.iter())
            .map(|shape| snap.shape(shape.iter().map(Vec::as_slice)))
            .collect()
    });
    let rule = match how {
        Combine::Either => OverlayRule::Union,
        Combine::Both => OverlayRule::Intersect,
    };
    Overlay::<i64>::from_subj_and_clip(&a, &b)
        .overlay(rule, FillRule::EvenOdd)
        .into_iter()
        .map(|shape| snap.restore(shape))
        .collect()
}

/// Rounds positions to whole steps for merging, and back.
struct Snap {
    scale: f64,
}

impl Snap {
    /// None if there is nothing to merge.
    fn around<'a>(points: impl Iterator<Item = &'a Point>) -> Option<Self> {
        let size = points.fold(0.0, |size: f64, p| size.max(p.x.abs()).max(p.y.abs()));
        (size > 0.0 && size.is_finite()).then(|| Self { scale: GRID / size })
    }

    fn point(&self, p: Point) -> IntPoint<i64> {
        let snap = |v: f64| (v * self.scale).round() as i64;
        IntPoint::new(snap(p.x), snap(p.y))
    }

    fn shape<'a>(&self, rings: impl Iterator<Item = &'a [Point]>) -> IntShape<i64> {
        rings
            .map(|ring| ring.iter().map(|&p| self.point(p)).collect())
            .collect()
    }

    fn restore(&self, shape: IntShape<i64>) -> Vec<Vec<Point>> {
        let restore = |p: IntPoint<i64>| Point {
            x: p.x as f64 / self.scale,
            y: p.y as f64 / self.scale,
        };
        shape
            .into_iter()
            .map(|ring| ring.into_iter().map(restore).collect())
            .collect()
    }
}

/// The edges of a closed ring.
pub(crate) fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> {
    let next = ring.iter().cycle().skip(1);
    ring.iter().zip(next).map(|(&a, &b)| (a, b))
}

/// Whether a closed ring surrounds a point.
pub(crate) fn inside(ring: &[Point], p: Point) -> bool {
    // Counts the edges to the right of the point. An odd number means that it is inside.
    let to_the_right = edges(ring).filter(|&(a, b)| {
        (a.y > p.y) != (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y)
    });
    to_the_right.count() % 2 == 1
}

pub(crate) fn distance_to_ring(ring: &[Point], p: Point) -> f64 {
    edges(ring)
        .map(|(a, b)| (nearest_on_segment(a, b, p) - p).length())
        .fold(f64::INFINITY, f64::min)
}

/// The middle of the area of a shape, given as an outer ring and its holes, running either way.
pub(crate) fn centroid<'a>(rings: impl Iterator<Item = &'a [Point]>) -> Point {
    let zero = Point { x: 0.0, y: 0.0 };
    let (mut origin, mut area, mut moment) = (None, 0.0, zero);
    for ring in rings {
        let is_outer = origin.is_none();
        // Near the shape, so that rounding stays small far from the origin.
        let origin = *origin.get_or_insert(ring[0]);
        let (mut ring_area, mut ring_moment) = (0.0, zero);
        for (a, b) in edges(ring) {
            let (a, b) = (a - origin, b - origin);
            ring_area += a.cross(b);
            ring_moment = ring_moment + (a + b) * a.cross(b);
        }
        let sign = ring_area.signum() * if is_outer { 1.0 } else { -1.0 };
        area += sign * ring_area;
        moment = moment + ring_moment * sign;
    }
    origin.unwrap_or(zero) + moment * (1.0 / (3.0 * area))
}

/// The middle of the widest stretch of a shape at height `y`, or None if it has none there.
pub(crate) fn widest_level<'a>(rings: impl Iterator<Item = &'a [Point]>, y: f64) -> Option<f64> {
    let mut crossings: Vec<f64> = rings
        .flat_map(edges)
        .filter(|(a, b)| (a.y > y) != (b.y > y))
        .map(|(a, b)| a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y))
        .collect();
    crossings.sort_by(f64::total_cmp);
    crossings
        .as_chunks::<2>()
        .0
        .iter()
        .max_by(|a, b| (a[1] - a[0]).total_cmp(&(b[1] - b[0])))
        .map(|widest| (widest[0] + widest[1]) / 2.0)
}

fn nearest_on_segment(a: Point, b: Point, p: Point) -> Point {
    let along = b - a;
    let squared = along.dot(along);
    let share = if squared > 0.0 {
        ((p - a).dot(along) / squared).clamp(0.0, 1.0)
    } else {
        0.0
    };
    a + along * share
}

/// Where two segments come within `reach` of each other. Of several such places, the one nearest to
/// `target`. An end of a segment that is within reach is kept exactly.
pub(crate) fn segments_nearest(
    (a, b): (Point, Point),
    (c, d): (Point, Point),
    reach: f64,
    target: Point,
) -> Option<Point> {
    let distance = |p: Point| (p - target).length();
    let ends = [(a, c, d), (b, c, d), (c, a, b), (d, a, b)]
        .into_iter()
        .filter(|&(p, from, to)| (nearest_on_segment(from, to, p) - p).length() <= reach)
        .map(|(p, _, _)| p);
    let (u, v) = (b - a, d - c);
    let cross = u.cross(v);
    if cross.abs() > SIDE_BY_SIDE * u.length() * v.length() {
        let [s, t] = [(c - a).cross(v) / cross, (c - a).cross(u) / cross];
        let crossing = ((0.0..=1.0).contains(&s) && (0.0..=1.0).contains(&t)).then(|| a + u * s);
        // An end just past the other line is where the player meant them to meet.
        return ends
            .min_by(|&p, &q| distance(p).total_cmp(&distance(q)))
            .or(crossing);
    }
    // They run side by side, or nearly, so they may be close along a whole stretch.
    let p = nearest_on_segment(a, b, target);
    let along = (nearest_on_segment(c, d, p) - p).length() <= reach;
    ends.chain(along.then_some(p))
        .min_by(|&p, &q| distance(p).total_cmp(&distance(q)))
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

    #[test]
    fn middle_of_a_shape_leaves_out_its_holes() {
        let outer = polygon(&[(100.0, 0.0), (106.0, 0.0), (106.0, 4.0), (100.0, 4.0)]);
        // Runs the other way round.
        let hole = polygon(&[(104.0, 1.0), (104.0, 3.0), (105.0, 3.0), (105.0, 1.0)]);
        let middle = centroid([&outer[..], &hole[..]].into_iter());
        // Area 24 around 103, less 2 around 104.5.
        assert!((middle.x - (24.0 * 103.0 - 2.0 * 104.5) / 22.0).abs() < 1e-9);
        assert!((middle.y - 2.0).abs() < 1e-9);
        // Level with the hole, the left side is wider.
        let level = widest_level([&outer[..], &hole[..]].into_iter(), 2.0);
        assert!((level.unwrap() - 102.0).abs() < 1e-9);
        assert_eq!(widest_level([&outer[..]].into_iter(), 5.0), None);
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
    fn combines_shapes_with_holes() {
        let square =
            |x: f64, size: f64| polygon(&[(x, 0.0), (x + size, 0.0), (x + size, size), (x, size)]);
        // One with a hole of 1 m, and one that covers half of the hole.
        let hole = polygon(&[(1.0, 1.0), (2.0, 1.0), (2.0, 2.0), (1.0, 2.0)]);
        let framed = [vec![square(0.0, 3.0), hole]];
        let other = [vec![square(1.5, 3.0)]];
        let area = |a: &[Vec<Vec<Point>>], b: &[Vec<Vec<Point>>], how: Combine| -> f64 {
            (combine(a, b, how).iter())
                .map(|rings| {
                    let holes: f64 = rings[1..].iter().map(|r| polygon_area(r)).sum();
                    polygon_area(&rings[0]) - holes
                })
                .sum()
        };
        assert!((area(&framed, &other, Combine::Either) - 13.0).abs() < 1e-9);
        assert!((area(&framed, &other, Combine::Both) - 4.0).abs() < 1e-9);
        assert!((area(&framed, &[], Combine::Either) - 8.0).abs() < 1e-9);
        assert_eq!(area(&framed, &[], Combine::Both), 0.0);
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
