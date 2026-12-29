use serde::{Deserialize, Serialize};

use crate::curve::Piece;
use crate::geometry::polygon_area;
use crate::outline::{Centreline, Strip, outline, strips};
use crate::{CurveType, HeightProfile, MaterialId, ModelError, Point};

/// A point the player placed, with the member's height there.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Station {
    pub position: Point,
    /// Size across the member's centreline, in the design plane.
    pub height: f64,
}

/// A solid shape along a curve through its stations. Height varies smoothly between them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Member {
    pub material: MaterialId,
    pub curve: CurveType,
    pub stations: Vec<Station>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Structure {
    pub members: Vec<Member>,
}

impl Member {
    /// Checks each station. [`Member::outline`] also checks the shape they make together.
    pub fn validate(&self) -> Result<(), ModelError> {
        self.validate_positions()?;
        if self.stations.iter().any(|s| !valid_height(s.height)) {
            return Err(ModelError::InvalidHeight);
        }
        Ok(())
    }

    fn validate_positions(&self) -> Result<(), ModelError> {
        if self.stations.len() < 2 {
            return Err(ModelError::TooFewStations);
        }
        if self.stations.iter().any(|s| !s.position.is_finite()) {
            return Err(ModelError::NonFinitePosition);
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

    /// Closed outline in the design plane: left edge first, then the right edge back.
    /// It never crosses itself.
    ///
    /// This is the single source of a member's shape for cost, analysis and rendering.
    pub fn outline(&self) -> Result<Vec<Point>, ModelError> {
        self.validate()?;
        let heights = self.heights();
        let steps = Centreline::steps_for(&heights);
        outline(&Centreline::new(&self.pieces(), |_| steps), &heights)
    }

    /// The shape of [`Member::outline`] cut at its corners, with its curves followed more
    /// closely, for building a mesh. Fails whenever the outline does, and rarely when only
    /// the closer look finds that a bend is too tight.
    pub fn strips(&self) -> Result<Vec<Strip>, ModelError> {
        self.outline()?;
        let (heights, pieces) = (self.heights(), self.pieces());
        let steps = |i| Centreline::fine_steps_for(&pieces, &heights, i);
        strips(&Centreline::new(&pieces, steps), &heights)
    }

    /// Area in the design plane, in m².
    pub fn area(&self) -> Result<f64, ModelError> {
        Ok(polygon_area(&self.outline()?))
    }

    /// The same member with its heights filled in from a profile.
    ///
    /// An arch needs a height in the middle, so a member with only two points gains one there.
    /// Otherwise only existing points get heights, so an arch reaches its middle height only if
    /// one of them is halfway along.
    pub fn with_height_profile(&self, profile: HeightProfile) -> Result<Self, ModelError> {
        self.validate_positions()?;
        let mut member = self.clone();
        if let ([a, b], HeightProfile::Arched { .. }) = (&self.stations[..], profile) {
            let middle = Station {
                position: (a.position + b.position) * 0.5,
                height: a.height,
            };
            member.stations.insert(1, middle);
        }
        let distances = Centreline::new(&member.pieces(), |_| 1).distances;
        let length = distances[distances.len() - 1];
        for (station, distance) in member.stations.iter_mut().zip(distances) {
            station.height = profile.at(distance / length);
        }
        member.validate()?;
        Ok(member)
    }

    fn heights(&self) -> Vec<f64> {
        self.stations.iter().map(|s| s.height).collect()
    }

    fn pieces(&self) -> Vec<Piece> {
        let points: Vec<Point> = self.stations.iter().map(|s| s.position).collect();
        self.curve.pieces(&points)
    }
}

fn valid_height(height: f64) -> bool {
    height.is_finite() && height > 0.0
}

#[cfg(test)]
mod tests {
    use std::f64::consts::PI;

    use super::*;

    fn member(curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
        Member {
            material: MaterialId::Steel,
            curve,
            stations: points
                .iter()
                .map(|&(x, y, height)| Station {
                    position: Point { x, y },
                    height,
                })
                .collect(),
        }
    }

    fn straight(points: &[(f64, f64, f64)]) -> Member {
        member(CurveType::Straight, points)
    }

    fn smooth(points: &[(f64, f64, f64)]) -> Member {
        member(CurveType::Smooth, points)
    }

    /// Half circle of radius 10 about the origin.
    fn half_circle(heights: [f64; 3]) -> Member {
        let [a, b, c] = heights;
        smooth(&[(-10.0, 0.0, a), (0.0, 10.0, b), (10.0, 0.0, c)])
    }

    fn assert_outline(member: &Member, expected: &[(f64, f64)]) {
        let outline = member.outline().unwrap();
        assert_eq!(outline.len(), expected.len(), "{outline:?}");
        for (p, &(x, y)) in outline.iter().zip(expected) {
            assert!((*p - Point { x, y }).length() < 1e-12, "{p:?} != {x}, {y}");
        }
    }

    fn assert_relative(actual: f64, expected: f64, tolerance: f64) {
        let error = (actual - expected).abs() / expected;
        assert!(error < tolerance, "{actual} != {expected}, off by {error}");
    }

    #[test]
    fn straight_member_outline_is_a_rectangle() {
        for curve in [CurveType::Straight, CurveType::Smooth] {
            assert_outline(
                &member(curve, &[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0)]),
                &[(0.0, 1.0), (10.0, 1.0), (10.0, -1.0), (0.0, -1.0)],
            );
        }
    }

    #[test]
    fn area_matches_length_times_mean_height_at_any_angle() {
        let tapered = straight(&[(1.0, 1.0, 1.0), (4.0, 5.0, 3.0)]);
        assert_relative(tapered.area().unwrap(), 5.0 * 2.0, 1e-12);
    }

    #[test]
    fn corner_keeps_its_full_height() {
        // An L of two 2 m wide bars, turning left and then turning right.
        for side in [1.0, -1.0] {
            let bent = straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, 10.0 * side, 2.0)]);
            assert_relative(bent.area().unwrap(), 11.0 * 2.0 + 9.0 * 2.0, 1e-12);
        }
        assert_outline(
            &straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, 10.0, 2.0)]),
            &[
                (0.0, 1.0),
                (9.0, 1.0),
                (9.0, 10.0),
                (11.0, 10.0),
                (11.0, -1.0),
                (0.0, -1.0),
            ],
        );
    }

    #[test]
    fn very_sharp_corner_is_cut_instead_of_spiking() {
        let (sin, cos) = 170f64.to_radians().sin_cos();
        let hairpin = straight(&[
            (0.0, 0.0, 1.0),
            (20.0, 0.0, 1.0),
            (20.0 + 20.0 * cos, 20.0 * sin, 1.0),
        ]);
        let outline = hairpin.outline().unwrap();
        let corner = Point { x: 20.0, y: 0.0 };
        let tip = outline
            .iter()
            .filter(|p| p.x > corner.x)
            .map(|p| (*p - corner).length());
        // Uncut, the tip would reach 5.7 m.
        assert!(tip.fold(0.0, f64::max) < 1.2);
        assert_eq!(outline.len(), 8);
        // The full bars, plus the wedge each half of the cut corner adds on the outside, less
        // the overlap on the inside. The wedge is two triangles about the corner.
        let (s, c) = 85f64.to_radians().sin_cos();
        let (half, reach) = (0.5, 1.0);
        let half_cut = (half - reach * c) / s;
        let along_bar = reach * s - half_cut * c;
        let wedge = half * along_bar + reach * half_cut;
        let expected = 40.0 + wedge - half * half * s / c;
        assert_relative(hairpin.area().unwrap(), expected, 1e-9);
    }

    #[test]
    fn corner_at_the_cut_limit_works_at_any_rotation() {
        for turn in [120f64, -120.0] {
            for rotation in 0..360 {
                let a = f64::from(rotation).to_radians();
                let b = a + turn.to_radians();
                let (x, y) = (-10.0 + 10.0 * a.cos(), -6.0 + 10.0 * a.sin());
                let bent = straight(&[
                    (-10.0, -6.0, 1.0),
                    (x, y, 1.0),
                    (x + 10.0 * b.cos(), y + 10.0 * b.sin(), 1.0),
                ]);
                // A full mitre adds outside exactly what the inside loses.
                assert_relative(bent.area().unwrap(), 20.0, 1e-7);
            }
        }
    }

    #[test]
    fn strips_have_the_area_of_the_outline_and_meet_at_corners() {
        let mut cases = vec![
            straight(&[(0.0, 0.0, 1.0), (10.0, 0.0, 3.0), (10.0, 10.0, 1.0)]),
            straight(&[(0.0, 0.0, 1.0), (20.0, 0.0, 1.0), (1.0, 4.0, 1.0)]),
            straight(&[
                (0.0, 0.0, 2.0),
                (9.9, 0.0, 2.0),
                (10.0, 0.0, 2.0),
                (10.0, -9.0, 2.0),
            ]),
            half_circle([1.0, 2.0, 1.5]),
        ];
        for i in 0..cases.len() {
            let mut reversed = cases[i].clone();
            reversed.stations.reverse();
            cases.push(reversed);
        }
        for member in cases {
            let strips = member.strips().unwrap();
            let positions = |edge: &[crate::EdgePoint]| -> Vec<Point> {
                edge.iter().map(|p| p.position).collect()
            };
            let area: f64 = strips
                .iter()
                .map(|s| {
                    let mut loop_ = positions(&s.left);
                    loop_.extend(positions(&s.right).iter().rev());
                    polygon_area(&loop_)
                })
                .sum();
            assert_relative(area, member.area().unwrap(), 2e-3);
            for s in &strips {
                for edge in [&s.left, &s.right] {
                    assert!(edge.windows(2).all(|w| w[0].along < w[1].along), "{edge:?}");
                }
            }
            for w in strips.windows(2) {
                assert_eq!(w[0].end, w[1].start);
                assert_eq!(w[0].left.last().unwrap().position, w[1].left[0].position);
                assert_eq!(w[0].right.last().unwrap().position, w[1].right[0].position);
            }
        }
        assert_eq!(half_circle([1.0; 3]).strips().unwrap().len(), 1);
    }

    #[test]
    fn point_on_a_straight_run_does_not_limit_a_nearby_corner() {
        for x in [8.0, 9.0, 9.9] {
            let bent = straight(&[
                (0.0, 0.0, 2.0),
                (x, 0.0, 2.0),
                (10.0, 0.0, 2.0),
                (10.0, 10.0, 2.0),
            ]);
            assert_relative(bent.area().unwrap(), 40.0, 1e-12);
        }
    }

    #[test]
    fn end_next_to_a_bend_stays_square_in_either_direction() {
        let mut bent = straight(&[(0.0, 0.0, 2.0), (1.05, 0.0, 2.0), (1.05, 10.0, 2.0)]);
        assert_relative(bent.area().unwrap(), 22.1, 1e-12);
        bent.stations.reverse();
        assert_relative(bent.area().unwrap(), 22.1, 1e-12);
    }

    #[test]
    fn changing_height_stays_clean_at_a_corner() {
        let bent = straight(&[(0.0, 0.0, 1.0), (10.0, 0.0, 3.0), (10.0, 10.0, 1.0)]);
        let outline = bent.outline().unwrap();
        for corner in [(8.5, 1.5), (11.5, -1.5)] {
            let corner = Point {
                x: corner.0,
                y: corner.1,
            };
            assert!(outline.iter().any(|p| (*p - corner).length() < 1e-12));
        }
        let shortest = (outline.iter().zip(outline.iter().cycle().skip(1)))
            .map(|(a, b)| (*b - *a).length())
            .fold(f64::INFINITY, f64::min);
        assert!(shortest > 0.2, "tiny edge of {shortest} m");
    }

    #[test]
    fn arc_matches_the_exact_ring_sector() {
        let arc = half_circle([2.0; 3]);
        for p in arc.outline().unwrap() {
            let radius = p.length();
            let error = (radius - 11.0).abs().min((radius - 9.0).abs());
            assert!(error < 0.005, "radius {radius}");
        }
        assert_relative(arc.area().unwrap(), 10.0 * PI * 2.0, 1e-3);
    }

    #[test]
    fn tapered_arc_has_the_exact_area() {
        // Area is the height integrated along the centreline, because both edges are equally far.
        let arc = half_circle([1.0, 2.0, 3.0]);
        assert_relative(arc.area().unwrap(), 10.0 * PI * 2.0, 1e-3);
    }

    #[test]
    fn arched_profile_has_the_area_of_a_parabola() {
        let profile = HeightProfile::Arched {
            ends: 2.0,
            middle: 1.0,
        };
        let beam = straight(&[(0.0, 0.0, 1.0), (12.0, 0.0, 1.0)])
            .with_height_profile(profile)
            .unwrap();
        assert_eq!(
            beam,
            straight(&[(0.0, 0.0, 2.0), (6.0, 0.0, 1.0), (12.0, 0.0, 2.0)])
        );
        assert_relative(beam.area().unwrap(), 12.0 * (1.0 + 1.0 / 3.0), 1e-3);
    }

    #[test]
    fn profile_follows_distance_along_the_curve() {
        // The middle point is a third of the way along the arc, not along the span.
        let (sin, cos) = 120f64.to_radians().sin_cos();
        let arc = smooth(&[
            (-10.0, 0.0, 1.0),
            (10.0 * cos, 10.0 * sin, 1.0),
            (10.0, 0.0, 1.0),
        ]);
        let tapered = HeightProfile::Tapered {
            start: 1.0,
            end: 4.0,
        };
        let heights: Vec<f64> = arc
            .with_height_profile(tapered)
            .unwrap()
            .stations
            .iter()
            .map(|s| s.height)
            .collect();
        assert_eq!((heights[0], heights[2]), (1.0, 4.0));
        assert_relative(heights[1], 2.0, 2e-3);
    }

    #[test]
    fn profile_replaces_bad_heights_and_rejects_its_own() {
        let beam = straight(&[(0.0, 0.0, -1.0), (1.0, 0.0, f64::NAN)]);
        let constant = |height| beam.with_height_profile(HeightProfile::Constant { height });
        assert!(constant(0.5).unwrap().outline().is_ok());
        assert_eq!(constant(0.0), Err(ModelError::InvalidHeight));
    }

    #[test]
    fn rejects_shapes_that_cross_themselves() {
        let points = [
            (0.0, 0.0, 0.5),
            (10.0, 0.0, 0.5),
            (10.0, 10.0, 0.5),
            (5.0, -10.0, 0.5),
        ];
        for curve in [CurveType::Straight, CurveType::Smooth] {
            assert_eq!(
                member(curve, &points).outline(),
                Err(ModelError::CrossesItself)
            );
        }
        // The centreline clears itself, but the thickness does not.
        let u = |height| {
            straight(&[
                (0.0, 0.0, height),
                (10.0, 0.0, 1.0),
                (10.0, 3.0, 1.0),
                (0.0, 3.0, height),
            ])
        };
        assert!(u(2.0).outline().is_ok());
        assert_eq!(u(4.0).outline(), Err(ModelError::CrossesItself));
    }

    #[test]
    fn rejects_bends_with_no_room_on_the_inside() {
        let short_leg =
            |height| straight(&[(0.0, 0.0, height), (10.0, 0.0, height), (10.0, 1.0, height)]);
        assert!(short_leg(1.9).outline().is_ok());
        assert_eq!(
            short_leg(2.1).outline(),
            Err(ModelError::BendTooTight { station: 1 })
        );
        // Here the wide bend is the first one, and the short leg follows it.
        let wide_first = straight(&[
            (0.0, 0.0, 1.0),
            (10.0, 0.0, 3.0),
            (10.0, 1.6, 1.0),
            (0.0, 9.0, 1.0),
        ]);
        assert_eq!(
            wide_first.outline(),
            Err(ModelError::BendTooTight { station: 1 })
        );
        // A smooth bend that is only too thick near its far end.
        assert_eq!(
            half_circle([1.0, 1.0, 30.0]).outline(),
            Err(ModelError::BendTooTight { station: 2 })
        );
        // The inner radius reaches zero when the height is twice the radius.
        assert!(half_circle([19.0; 3]).outline().is_ok());
        assert!(matches!(
            half_circle([21.0; 3]).outline(),
            Err(ModelError::BendTooTight { .. })
        ));
    }

    #[test]
    fn rejects_doubling_back() {
        for curve in [CurveType::Straight, CurveType::Smooth] {
            for end in [1.0, 0.0, -3.0] {
                let folded = member(curve, &[(0.0, 0.0, 1.0), (5.0, 0.0, 1.0), (end, 0.0, 1.0)]);
                assert!(folded.outline().is_err(), "{curve:?} back to {end}");
            }
        }
    }

    #[test]
    fn rejects_invalid_members() {
        let cases = [
            (straight(&[(0.0, 0.0, 1.0)]), ModelError::TooFewStations),
            (
                straight(&[(0.0, 0.0, 1.0), (0.0, 0.0, 1.0)]),
                ModelError::CoincidentStations,
            ),
            (
                straight(&[(0.0, 0.0, 0.0), (1.0, 0.0, 1.0)]),
                ModelError::InvalidHeight,
            ),
            (
                straight(&[(f64::NAN, 0.0, 1.0), (1.0, 0.0, 1.0)]),
                ModelError::NonFinitePosition,
            ),
        ];
        for (member, error) in cases {
            assert_eq!(member.outline(), Err(error));
        }
    }
}
