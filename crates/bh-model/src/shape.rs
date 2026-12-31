//! Preset shapes: members that fill a box around the line between two points instead of following it.

use crate::geometry::edges;
use crate::outline::{EdgePoint, HEIGHT_STEPS, Outline, Strip};
use crate::{CurveType, ModelError, Point};

/// Corners of an oval's outline, whose area then falls short by 0.2%.
const OVAL_CORNERS: usize = 64;
/// The tips of a shape count as at least this share of its height. An overlap is told from an edge that
/// only touches by how it compares to the height there, which at a tip is nothing.
const LEAST_HEIGHT: f64 = 0.1;

/// An oval or a polygon, stretched and turned to fit its box. It is the same on both sides of its axis,
/// and bulges outwards everywhere.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shape {
    curve: CurveType,
    centre: Point,
    /// From the centre to the end of the box, and to its left side.
    along: Point,
    across: Point,
}

impl Shape {
    /// `None` if members with this curve follow a line, or are circles. The ends must differ.
    pub(crate) fn new(curve: CurveType, [start, end]: [Point; 2], height: f64) -> Option<Self> {
        upper_side(curve)?;
        let along = (end - start) * 0.5;
        Some(Self {
            curve,
            centre: start + along,
            along,
            across: along.unit()?.left() * (height / 2.0),
        })
    }

    /// How long its box is, from one of its points to the other.
    pub(crate) fn length(&self) -> f64 {
        2.0 * self.along.length()
    }

    /// A place in the box, which reaches from -1 to 1 in both directions.
    pub fn at(&self, place: Point) -> Point {
        self.centre + self.along * place.x + self.across * place.y
    }

    /// The corners of a polygon as places in the box, clockwise. `None` for an oval.
    pub fn corners(&self) -> Option<Vec<Point>> {
        (self.curve != CurveType::Oval).then(|| self.ring())
    }

    /// A shape that is much longer than wide, or wider than long, as a strip in its longer direction.
    /// Pointed ends are blunt there, by too little to matter.
    pub fn strip(&self) -> Option<Strip> {
        /// How many times as long it must be.
        const LONG: f64 = 2.0;
        /// Width of a pointed end, as a share of the whole width.
        const TIP: f64 = 0.02;
        let (along, across) = (self.along.length(), self.across.length());
        let is_upright = across > along;
        let (length, width) = (along.max(across), along.min(across));
        if length <= LONG * width {
            return None;
        }
        // Turned so that `x` runs in the longer direction, and `y` to the left of it.
        let turned = |p: Point| {
            if is_upright {
                Point { x: p.y, y: -p.x }
            } else {
                p
            }
        };
        let back = |p: Point| {
            if is_upright {
                Point { x: -p.y, y: p.x }
            } else {
                p
            }
        };
        let ring: Vec<Point> = self.ring().into_iter().map(turned).collect();
        let mut places: Vec<f64> = ring.iter().map(|p| p.x).collect();
        places.sort_by(f64::total_cmp);
        places.dedup_by(|next, kept| *next - *kept < 1e-9);
        let mut ribs: Vec<[Point; 2]> = places.iter().map(|&x| rib(&ring, x)).collect();
        for _ in 0..2 {
            blunt(&mut ribs, 2.0 * TIP, width / length);
            // The other end next, and then as they were.
            ribs.reverse();
        }
        let edge = |side: usize| -> Vec<EdgePoint> {
            (ribs.iter())
                .map(|rib| EdgePoint {
                    along: (rib[side].x + 1.0) * length,
                    position: self.at(back(rib[side])),
                })
                .collect()
        };
        let (left, right) = (edge(1), edge(0));
        Some(Strip {
            start: left[0].along,
            end: left[left.len() - 1].along,
            left,
            right,
        })
    }

    pub(crate) fn outline(&self) -> Result<Outline, ModelError> {
        let boundary: Vec<Point> = self.ring().into_iter().map(|p| self.at(p)).collect();
        if !boundary.iter().all(|p| p.is_finite()) {
            return Err(ModelError::NonFinitePosition);
        }
        Ok(Outline {
            boundary,
            holes: Vec::new(),
        })
    }

    /// Positions along the axis, and the height at each.
    pub(crate) fn centreline(&self) -> Vec<(Point, f64)> {
        let upper = upper_side(self.curve).expect("checked when it was made");
        let height = 2.0 * self.across.length();
        (0..=HEIGHT_STEPS)
            .map(|step| {
                let x = 2.0 * step as f64 / HEIGHT_STEPS as f64 - 1.0;
                let share = height_at(&upper, x).max(LEAST_HEIGHT);
                (self.at(Point { x, y: 0.0 }), height * share)
            })
            .collect()
    }

    /// The whole outline in the box, clockwise.
    fn ring(&self) -> Vec<Point> {
        let upper = upper_side(self.curve).expect("checked when it was made");
        let lower = upper.iter().rev().filter(|p| p.y > 0.0);
        let lower: Vec<Point> = lower.map(|p| Point { x: p.x, y: -p.y }).collect();
        [upper, lower].concat()
    }
}

/// The left side of a shape in its box, from start to end. The right side mirrors it.
///
/// PLACEHOLDER: which shapes there are, and how far they can be changed, is open (#185). To add one, add
/// a curve type and give its side here.
fn upper_side(curve: CurveType) -> Option<Vec<Point>> {
    const OCTAGON: f64 = std::f64::consts::SQRT_2 - 1.0;
    let side: &[(f64, f64)] = match curve {
        CurveType::Straight | CurveType::Smooth | CurveType::Circle | CurveType::Layer => {
            return None;
        }
        CurveType::Oval => {
            let half = OVAL_CORNERS / 2;
            let corner = |i: usize| {
                let (sin, cos) = (i as f64 * std::f64::consts::PI / half as f64).sin_cos();
                // The ends lie exactly on the axis.
                let y = if i.is_multiple_of(half) { 0.0 } else { sin };
                Point { x: -cos, y }
            };
            return Some((0..=half).map(corner).collect());
        }
        CurveType::Triangle => &[(-1.0, 1.0), (1.0, 0.0)],
        CurveType::Hexagon => &[(-1.0, 0.0), (-0.5, 1.0), (0.5, 1.0), (1.0, 0.0)],
        CurveType::Octagon => &[
            (-1.0, OCTAGON),
            (-OCTAGON, 1.0),
            (OCTAGON, 1.0),
            (1.0, OCTAGON),
        ],
    };
    Some(side.iter().map(|&(x, y)| Point { x, y }).collect())
}

/// The lowest and the highest place of a ring at `x`. It must bulge outwards everywhere.
fn rib(ring: &[Point], x: f64) -> [Point; 2] {
    let heights = edges(ring).flat_map(|(a, b)| {
        let share = |x: f64| (x - a.x) / (b.x - a.x);
        if a.x == b.x {
            [(a.x == x).then_some(a.y), (a.x == x).then_some(b.y)]
        } else {
            let share = share(x);
            let is_on = (-1e-9..=1.0 + 1e-9).contains(&share);
            [is_on.then_some(a.y + (b.y - a.y) * share), None]
        }
    });
    let (low, high) = (heights.flatten()).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), y| {
        (l.min(y), h.max(y))
    });
    [low, high].map(|y| Point { x, y })
}

/// Makes the first of the lines across a shape as wide as `tip`, if it is narrower. `squash` is how much
/// shorter a length across really is than one along that is as long in the box.
fn blunt(ribs: &mut Vec<[Point; 2]>, tip: f64, squash: f64) {
    let width = |rib: &[Point; 2]| rib[1].y - rib[0].y;
    if width(&ribs[0]) >= tip {
        return;
    }
    let end = ribs[0];
    let next = (ribs.iter().position(|rib| width(rib) >= tip)).expect("it is wider somewhere");
    let (a, b) = (ribs[next - 1], ribs[next]);
    let share = (tip - width(&a)) / (width(&b) - width(&a));
    let cut = [0, 1].map(|side| a[side] + (b[side] - a[side]) * share);
    ribs.splice(..next, [cut]);
    // A round end stops there. The rest of a pointed one goes on as narrow as that.
    let gap = end[0].x - cut[0].x;
    if gap.abs() > tip * squash {
        ribs.insert(
            0,
            cut.map(|p| Point {
                x: end[0].x,
                y: p.y,
            }),
        );
    }
}

/// How far a side is from the axis at `x`.
fn height_at(side: &[Point], x: f64) -> f64 {
    let next = side.partition_point(|p| p.x < x).clamp(1, side.len() - 1);
    let (a, b) = (side[next - 1], side[next]);
    a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x)
}

#[cfg(test)]
mod tests {
    use std::f64::consts::PI;

    use super::*;
    use crate::{
        HeightProfile, JointType, MaterialId, Member, Placement, Site, Station, Structure, joints,
        member_parts,
    };

    const SHAPES: [CurveType; 4] = [
        CurveType::Oval,
        CurveType::Triangle,
        CurveType::Hexagon,
        CurveType::Octagon,
    ];

    fn at(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    fn member(curve: CurveType, height: f64, points: &[(f64, f64)]) -> Member {
        let station = |&(x, y): &(f64, f64)| Station {
            position: at(x, y),
            height,
        };
        Member {
            road: false,
            placement: Placement::default(),
            material: MaterialId::Steel,
            curve,
            stations: points.iter().map(station).collect(),
        }
    }

    fn assert_near(actual: f64, expected: f64, tolerance: f64) {
        let error = (actual / expected - 1.0).abs();
        assert!(error < tolerance, "{actual} is not {expected}: {error}");
    }

    #[test]
    fn each_has_the_area_of_its_kind_wherever_it_points() {
        // As shares of the box.
        let shares = [PI / 4.0, 0.5, 0.75, 2.0 * 2f64.sqrt() - 2.0];
        for (curve, share) in SHAPES.into_iter().zip(shares) {
            for (x, y) in [(5.0, 0.0), (0.0, 5.0), (-3.0, 4.0), (-4.0, -3.0)] {
                let shape = member(curve, 2.0, &[(1.0, 1.0), (1.0 + x, 1.0 + y)]);
                let tolerance = if curve == CurveType::Oval {
                    2e-3
                } else {
                    1e-12
                };
                assert_near(shape.area().unwrap(), share * 10.0, tolerance);
            }
        }
    }

    #[test]
    fn each_reaches_all_four_sides_of_its_box() {
        for curve in SHAPES {
            let shape = member(curve, 3.0, &[(1.0, 2.0), (9.0, 2.0)]);
            let (low, high) = shape.outline().unwrap().bounds();
            assert!((low - at(1.0, 0.5)).length() < 1e-12, "{curve:?}: {low:?}");
            assert!(
                (high - at(9.0, 3.5)).length() < 1e-12,
                "{curve:?}: {high:?}"
            );
        }
    }

    #[test]
    fn regular_ones_have_equal_sides() {
        let across = [
            (CurveType::Triangle, 2.0 / 3f64.sqrt()),
            (CurveType::Hexagon, 3f64.sqrt() / 2.0),
            (CurveType::Octagon, 1.0),
        ];
        for (curve, height) in across {
            let ring = member(curve, height, &[(0.0, 0.0), (1.0, 0.0)]);
            let ring = ring.outline().unwrap().boundary;
            let side = |i: usize| (ring[(i + 1) % ring.len()] - ring[i]).length();
            for i in 1..ring.len() {
                assert_near(side(i), side(0), 1e-12);
            }
        }
    }

    #[test]
    fn a_triangle_points_at_its_second_point() {
        let arrow = member(CurveType::Triangle, 2.0, &[(0.0, 0.0), (0.0, 5.0)]);
        let corners = arrow.outline().unwrap().boundary;
        assert_eq!(corners, [at(-1.0, 0.0), at(0.0, 5.0), at(1.0, 0.0)]);
    }

    #[test]
    fn the_axis_has_the_height_there() {
        let axis = |curve| {
            let shape = member(curve, 2.0, &[(0.0, 0.0), (8.0, 0.0)]);
            shape.axis().unwrap()
        };
        for curve in SHAPES {
            let axis = axis(curve);
            assert_eq!(axis[0].position, at(0.0, 0.0));
            assert_eq!(axis[axis.len() - 1].position, at(8.0, 0.0));
            assert!(axis.iter().all(|s| s.height > 0.0 && s.height <= 2.0));
        }
        let heights = |curve| [2, 8].map(|i| axis(curve)[i].height);
        assert_eq!(heights(CurveType::Triangle), [1.75, 1.0]);
        assert_eq!(heights(CurveType::Hexagon), [1.0, 2.0]);
        let [near_end, middle] = heights(CurveType::Oval);
        assert_near(near_end, 2.0 * (1.0 - 0.75f64 * 0.75).sqrt(), 0.01);
        assert_eq!(middle, 2.0);
    }

    #[test]
    fn has_no_profile_and_no_points_to_add() {
        for curve in SHAPES {
            let shape = member(curve, 2.0, &[(0.0, 0.0), (8.0, 0.0)]);
            assert_eq!(shape.middles(), Ok(vec![]));
            let arched = HeightProfile::Arched {
                ends: 2.0,
                middle: 1.0,
            };
            assert_eq!(shape.with_height_profile(arched), Ok(shape.clone()));
        }
        let beam = member(CurveType::Straight, 1.0, &[(0.0, 0.0), (8.0, 0.0)]);
        assert_eq!(beam.as_shape(), None);
    }

    #[test]
    fn needs_two_ends_and_one_height() {
        for curve in SHAPES {
            let error = |member: Member| member.outline().unwrap_err();
            let points = [(0.0, 0.0), (8.0, 0.0), (9.0, 0.0)];
            for count in [0, 1, 3] {
                let shape = member(curve, 1.0, &points[..count]);
                assert_eq!(error(shape), ModelError::NotTwoEnds);
            }
            let flat = member(curve, 1.0, &[(1.0, 1.0); 2]);
            assert_eq!(error(flat), ModelError::CoincidentStations);
            let mut uneven = member(curve, 1.0, &points[..2]);
            uneven.stations[1].height = 2.0;
            assert_eq!(error(uneven), ModelError::UnevenShape);
            let endless = member(curve, f64::MAX, &[(-f64::MAX, 0.0), (f64::MAX, 0.0)]);
            assert_eq!(error(endless), ModelError::NonFinitePosition);
        }
    }

    #[test]
    fn starts_out_joined_as_other_members_are() {
        for curve in SHAPES {
            let beam = member(CurveType::Straight, 1.0, &[(-9.0, 0.0), (9.0, 0.0)]);
            let mut plate = member(curve, 3.0, &[(-1.5, 0.0), (1.5, 0.0)]);
            let first = |plate: &Member| {
                let structure = Structure::from(vec![beam.clone(), plate.clone()]);
                joints(&structure, &Site::default()).unwrap()[0].joint
            };
            assert_eq!(first(&plate), JointType::Merged);
            plate.material = MaterialId::Timber;
            assert_eq!(first(&plate), JointType::Bolted);
        }
    }

    #[test]
    fn splits_the_same_way_whether_drawn_long_or_wide() {
        for (length, depth) in [(20.0, 0.3), (12.0, 0.2), (8.0, 0.1)] {
            let half = length / 2.0;
            let long = member(CurveType::Oval, 2.0, &[(0.0, -half), (0.0, half)]);
            let wide = member(CurveType::Oval, length, &[(-1.0, 0.0), (1.0, 0.0)]);
            for oval in [long, wide] {
                let beam = member(CurveType::Straight, depth, &[(-5.0, 0.0), (5.0, 0.0)]);
                let structure = Structure::from(vec![oval, beam]);
                let parts = member_parts(&structure, &Site::default()).unwrap();
                assert_eq!(parts.iter().filter(|part| part.member == 0).count(), 3);
            }
        }
    }

    #[test]
    fn a_tip_that_only_touches_is_not_joined() {
        let joined = |curve, reach: f64| {
            let wall = member(CurveType::Straight, 1.0, &[(8.5, -5.0), (8.5, 5.0)]);
            let shape = member(curve, 2.0, &[(0.0, 0.0), (8.0 + reach, 0.0)]);
            let structure = Structure::from(vec![wall, shape]);
            !(joints(&structure, &Site::default()).unwrap()).is_empty()
        };
        for curve in SHAPES {
            assert!(!joined(curve, 1e-4), "{curve:?}");
            assert!(joined(curve, 0.1), "{curve:?}");
        }
    }
}
