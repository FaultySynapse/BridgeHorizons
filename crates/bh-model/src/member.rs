use serde::{Deserialize, Serialize};

use crate::curve::Piece;
use crate::layer::Layer;
use crate::outline::{Centreline, HEIGHT_STEPS, Outline, Strip, outline, strips};
use crate::{
    CurveType, HeightProfile, JointSetting, MaterialId, ModelError, Placement, Point, Shape, Trim,
};

/// A point the player placed, with the member's height there.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Station {
    pub position: Point,
    /// Size across the member's line, in the design plane. [`Placement`] says where it goes.
    pub height: f64,
}

/// A solid shape along a curve through its stations, or a preset [`Shape`] between two of them. Along a
/// curve, height varies smoothly from one to the next.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Member {
    pub material: MaterialId,
    pub curve: CurveType,
    pub stations: Vec<Station>,
    /// Whether vehicles drive on top of it. The surface for that weighs [`ROAD_MASS`].
    #[serde(default)]
    pub road: bool,
    /// Only for those that follow a line. A circle or a preset shape ignores it.
    #[serde(default)]
    pub placement: Placement,
}

/// What a road surface weighs, in kilograms for each square metre.
///
/// PLACEHOLDER: about 10 cm of asphalt. It has no price, as v decided (#112).
pub const ROAD_MASS: f64 = 250.0;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Structure {
    pub members: Vec<Member>,
    /// The player's choices, for some of the joints. [`crate::joints`] finds them all.
    pub joints: Vec<JointSetting>,
    /// The parts of members that the player has cut away. [`crate::member_parts`] finds them all.
    #[serde(default)]
    pub trims: Vec<Trim>,
}

/// Every joint is of the default type, and nothing is trimmed.
impl From<Vec<Member>> for Structure {
    fn from(members: Vec<Member>) -> Self {
        Self {
            members,
            ..Self::default()
        }
    }
}

impl Member {
    /// Checks each station. [`Member::outline`] also checks the shape they make together.
    pub fn validate(&self) -> Result<(), ModelError> {
        self.validate_positions()?;
        if self.stations.iter().any(|s| !valid_height(s.height)) {
            return Err(ModelError::InvalidHeight);
        }
        match (self.as_shape(), &self.stations[..]) {
            (Some(_), [a, b]) if a.height != b.height => Err(ModelError::UnevenShape),
            _ => Ok(()),
        }
    }

    /// The centre and radius, if this is a circle.
    pub fn as_circle(&self) -> Option<(Point, f64)> {
        match (self.curve, &self.stations[..]) {
            (CurveType::Circle, [centre]) => Some((centre.position, centre.height / 2.0)),
            _ => None,
        }
    }

    /// The preset shape, if this is one.
    pub fn as_shape(&self) -> Option<Shape> {
        match &self.stations[..] {
            [a, b] => Shape::new(self.curve, [a.position, b.position], a.height),
            _ => None,
        }
    }

    /// Whether it follows a line through its stations, which can have any number of them.
    fn is_path(&self) -> bool {
        matches!(self.curve, CurveType::Straight | CurveType::Smooth)
    }

    fn validate_positions(&self) -> Result<(), ModelError> {
        if self.curve == CurveType::Circle {
            if self.stations.len() != 1 {
                return Err(ModelError::NotOneCentre);
            }
        } else if self.curve == CurveType::Layer {
            if self.stations.len() < 2 {
                return Err(ModelError::TooFewStations);
            }
            let xs = || self.stations.iter().map(|s| s.position.x);
            if xs().zip(xs().skip(1)).any(|(x, next)| next <= x) {
                return Err(ModelError::LayerTurnsBack);
            }
        } else if !self.is_path() {
            if self.stations.len() != 2 {
                return Err(ModelError::NotTwoEnds);
            }
        } else if self.stations.len() < 2 {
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

    /// The member's solid shape in the design plane. Where it crosses itself or bends tightly, the
    /// parts merge into one.
    ///
    /// This is the single source of a member's shape, before anything is [trimmed](Trim) from it.
    pub fn outline(&self) -> Result<Outline, ModelError> {
        self.validate()?;
        if let Some((centre, radius)) = self.as_circle() {
            return Outline::circle(centre, radius);
        }
        if let Some(shape) = self.as_shape() {
            return shape.outline();
        }
        if let Some(layer) = Layer::new(self) {
            return layer.outline();
        }
        let heights = self.heights();
        let steps = Centreline::steps_for(&heights);
        outline(
            &Centreline::new(&self.pieces(), |_| steps),
            &heights,
            self.placement,
        )
    }

    /// The shape of [`Member::outline`] cut at its corners, with its curves followed more
    /// closely, for building a mesh. Strips may lie over each other or themselves, which
    /// [`Strip::any_lap`] tells. Fails whenever the outline does, and rarely when only the closer
    /// look finds that a curve turns back too sharply.
    /// A circle has none, and neither has a preset shape unless it is long.
    pub fn strips(&self) -> Result<Vec<Strip>, ModelError> {
        self.outline()?;
        if let Some(layer) = Layer::new(self) {
            return Ok(vec![layer.strip()]);
        }
        if !self.is_path() {
            let strip = self.as_shape().and_then(|shape| shape.strip());
            return Ok(strip.into_iter().collect());
        }
        let (heights, pieces) = (self.heights(), self.pieces());
        let steps = |i| Centreline::fine_steps_for(&pieces, &heights, i);
        strips(&Centreline::new(&pieces, steps), &heights, self.placement)
    }

    /// Area in the design plane, in m².
    pub fn area(&self) -> Result<f64, ModelError> {
        Ok(self.outline()?.area())
    }

    /// The same member with its heights filled in from a profile.
    ///
    /// An arch needs a height in the middle, so a member with only two points gains one there.
    /// Otherwise only existing points get heights, so an arch reaches its middle height only if
    /// one of them is halfway along. A circle or a preset shape has no profile, so it stays as it is.
    pub fn with_height_profile(&self, profile: HeightProfile) -> Result<Self, ModelError> {
        self.validate_positions()?;
        if !self.is_path() {
            self.validate()?;
            return Ok(self.clone());
        }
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

    /// A station on the line halfway between each two neighbours. Adding one to a straight member
    /// or an arc leaves its shape much as it is. A circle and a preset shape have none.
    pub fn middles(&self) -> Result<Vec<Station>, ModelError> {
        self.validate()?;
        if !self.is_path() {
            return Ok(Vec::new());
        }
        // Two steps, so that a straight piece has a sample in the middle.
        let middles = Centreline::new(&self.pieces(), |_| 2).middles(&self.heights());
        let station = |(position, height)| Station { position, height };
        Ok(middles.into_iter().map(station).collect())
    }

    /// Short straight steps along the middle of the material, with the height at each. They run
    /// through the stations if the material is centred on them, and for a preset shape. A circle has
    /// only its centre.
    pub fn axis(&self) -> Result<Vec<Station>, ModelError> {
        self.validate()?;
        let station = |(position, height)| Station { position, height };
        Ok(self.middle()?.into_iter().map(station).collect())
    }

    /// The same along the line of a member, so always through its stations. For adding points.
    pub fn path(&self) -> Result<Vec<Station>, ModelError> {
        let centred = Self {
            placement: Placement::Centred,
            ..self.clone()
        };
        centred.axis()
    }

    /// How far its line is from its right edge, as a share of the height. That is halfway for a
    /// circle or a preset shape.
    pub fn line_across(&self) -> f64 {
        let placement = if self.is_path() {
            self.placement
        } else {
            Placement::Centred
        };
        placement.share(-1.0)
    }

    /// The same as [`Member::axis`], for a member with valid stations.
    pub(crate) fn middle(&self) -> Result<Vec<(Point, f64)>, ModelError> {
        if let Some((centre, radius)) = self.as_circle() {
            return Ok(vec![(centre, 2.0 * radius)]);
        }
        if let Some(shape) = self.as_shape() {
            return Ok(shape.centreline());
        }
        if self.curve == CurveType::Layer {
            return Ok(self
                .stations
                .iter()
                .map(|s| (s.position, s.height))
                .collect());
        }
        let heights = self.heights();
        // Heights are needed between stations, even where they change evenly.
        let steps = if heights.windows(2).all(|w| w[0] == w[1]) {
            1
        } else {
            HEIGHT_STEPS
        };
        Centreline::new(&self.pieces(), |_| steps).middle_of(&heights, self.placement)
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
    use crate::geometry::polygon_area;

    fn member(curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
        Member {
            road: false,
            placement: Placement::default(),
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

    /// Counts anything the strip covers twice, twice.
    fn strip_area(strip: &Strip) -> f64 {
        let edges = strip.left.iter().chain(strip.right.iter().rev());
        polygon_area(&edges.map(|p| p.position).collect::<Vec<_>>())
    }

    fn assert_outline(member: &Member, expected: &[(f64, f64)]) {
        let outline = member.outline().unwrap().boundary;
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
    fn middles_are_halfway_with_the_height_there() {
        let bent = straight(&[(0.0, 0.0, 1.0), (4.0, 0.0, 1.0), (4.0, 6.0, 3.0)]);
        let middles = bent.middles().unwrap();
        assert_eq!(middles[0].position, Point { x: 2.0, y: 0.0 });
        assert_eq!(middles[1].position, Point { x: 4.0, y: 3.0 });
        assert_eq!(middles[0].height, 1.0);
        assert!(middles[1].height > 1.0 && middles[1].height < 3.0);

        // On the arc, not on the chord. Each piece turns 90 degrees.
        for (middle, x) in half_circle([1.0; 3])
            .middles()
            .unwrap()
            .iter()
            .zip([-1.0, 1.0])
        {
            let expected = Point { x, y: 1.0 } * (10.0 * 0.5f64.sqrt());
            assert!((middle.position - expected).length() < 0.3, "{middle:?}");
            assert_relative(middle.position.length(), 10.0, 3e-4);
        }
        assert!(straight(&[(0.0, 0.0, 1.0)]).middles().is_err());
    }

    #[test]
    fn axis_follows_the_curve_with_the_height_along_it() {
        let axis = half_circle([1.0, 2.0, 1.0]).axis().unwrap();
        for station in &axis {
            assert_relative(station.position.length(), 10.0, 3e-4);
        }
        let highest = axis.iter().map(|s| s.height).fold(0.0, f64::max);
        assert_relative(highest, 2.0, 1e-9);
        assert!(straight(&[(0.0, 0.0, 1.0)]).axis().is_err());
    }

    #[test]
    fn adding_a_middle_leaves_the_shape_as_it_is() {
        let tapered = straight(&[(0.0, 0.0, 1.0), (6.0, 8.0, 3.0)]);
        for (member, tolerance) in [(tapered, 1e-12), (half_circle([2.0; 3]), 1e-3)] {
            let mut fuller = member.clone();
            fuller.stations.insert(1, member.middles().unwrap()[0]);
            assert_relative(fuller.area().unwrap(), member.area().unwrap(), tolerance);
        }
    }

    #[test]
    fn very_sharp_corner_is_cut_instead_of_spiking() {
        let (sin, cos) = 170f64.to_radians().sin_cos();
        let hairpin = straight(&[
            (0.0, 0.0, 1.0),
            (20.0, 0.0, 1.0),
            (20.0 + 20.0 * cos, 20.0 * sin, 1.0),
        ]);
        let outline = hairpin.outline().unwrap().boundary;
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
            let area: f64 = strips.iter().map(strip_area).sum();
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
        let outline = bent.outline().unwrap().boundary;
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
        for p in arc.outline().unwrap().boundary {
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

    fn laps(member: &Member) -> bool {
        Strip::any_lap(&member.strips().unwrap())
    }

    /// Checks the area, and that the member is one solid that covers itself once.
    fn assert_merges(member: &Member, area: f64, tolerance: f64) -> Outline {
        let outline = member.outline().unwrap();
        assert!(laps(member));
        assert_relative(outline.area(), area, tolerance);
        let covered: f64 = member.strips().unwrap().iter().map(strip_area).sum();
        assert!(covered > area, "{covered} covers nothing twice");
        outline
    }

    #[test]
    fn crossing_itself_counts_the_crossing_once_and_leaves_a_hole() {
        let points = [
            (0.0, 0.0),
            (10.0, 0.0),
            (10.0, 6.0),
            (4.0, 6.0),
            (4.0, -4.0),
        ];
        let pretzel = straight(&points.map(|(x, y)| (x, y, 1.0)));
        // 32 m of bar, less the square metre where it crosses.
        let outline = assert_merges(&pretzel, 31.0, 1e-9);
        assert_eq!(outline.holes.len(), 1);
        assert_relative(polygon_area(&outline.holes[0]), 25.0, 1e-9);

        // Two points of the crossing are 10 m from the centre, on a circle.
        let loop_ = smooth(&[
            (-20.0, 0.0, 1.0),
            (0.0, 0.0, 1.0),
            (10.0, 10.0, 1.0),
            (0.0, 20.0, 1.0),
            (-10.0, 10.0, 1.0),
            (0.0, 1.0, 1.0),
            (20.0, -8.0, 1.0),
        ]);
        let outline = loop_.outline().unwrap();
        assert!(laps(&loop_));
        assert_eq!(outline.holes.len(), 1);
    }

    #[test]
    fn thick_legs_that_reach_each_other_merge() {
        let u = |height| {
            straight(&[
                (0.0, 0.0, height),
                (10.0, 0.0, height),
                (10.0, 3.0, height),
                (0.0, 3.0, height),
            ])
        };
        assert!(!laps(&u(2.0)));
        // One block from (0, -2) to (12, 5).
        let outline = assert_merges(&u(4.0), 84.0, 1e-9);
        assert_eq!(outline.holes.len(), 0);
    }

    #[test]
    fn closing_a_ring_leaves_a_hole() {
        let ring = straight(&[
            (0.0, 0.0, 1.0),
            (10.0, 0.0, 1.0),
            (10.0, 10.0, 1.0),
            (0.0, 10.0, 1.0),
            (0.0, 0.0, 1.0),
        ]);
        // The ends are square, so they share a quarter and leave the outer corner open.
        let outline = assert_merges(&ring, 40.0 - 0.25, 1e-9);
        assert_eq!(outline.holes.len(), 1);
    }

    #[test]
    fn bends_with_no_room_on_the_inside_merge() {
        let short_leg =
            |height| straight(&[(0.0, 0.0, height), (10.0, 0.0, height), (10.0, 1.0, height)]);
        assert!(!laps(&short_leg(1.9)));
        // The leg ends 0.05 m below the side of the bar, which slopes down to it.
        let notch = 0.05 * (1.05 - 0.025 / 2.0);
        assert_merges(&short_leg(2.1), 11.05 * 2.1 - notch, 1e-9);

        // Two bends of 45 degrees closer together than the height.
        let chamfered = straight(&[
            (0.0, 0.0, 4.0),
            (9.0, 0.0, 4.0),
            (10.0, 1.0, 4.0),
            (10.0, 10.0, 4.0),
        ]);
        let cut = 3.0 - 2.0 * (PI / 8.0).tan();
        assert_merges(&chamfered, 12.0 * 4.0 + 8.0 * 4.0 - cut * cut / 2.0, 1e-9);
    }

    #[test]
    fn curve_tighter_than_its_height_fills_to_its_centre() {
        // Half a disc, less a speck at its centre.
        let disc = half_circle([21.0; 3]);
        assert_relative(disc.area().unwrap(), PI / 2.0 * 20.5 * 20.5, 1e-3);
        // Each strip still runs forward everywhere.
        for strip in disc.strips().unwrap() {
            let (inner, outer) = (&strip.right, &strip.left);
            assert_eq!(inner.len(), outer.len());
            for (i, o) in inner.windows(2).zip(outer.windows(2)) {
                let along = o[1].position - o[0].position;
                assert!((i[1].position - i[0].position).dot(along) > 0.0);
            }
        }
    }

    #[test]
    fn growing_past_the_limit_does_not_jump() {
        type Shape = fn(f64) -> Member;
        let shapes: [(Shape, f64); 3] = [
            (|h| half_circle([h; 3]), 19.6),
            (
                |h| straight(&[(0.0, 0.0, h), (10.0, 0.0, h), (10.0, 1.0, h)]),
                2.0,
            ),
            (
                |h| straight(&[(0.0, 0.0, h), (9.0, 0.0, h), (10.0, 1.0, h), (10.0, 9.0, h)]),
                2.0,
            ),
        ];
        for (shape, limit) in shapes {
            let area = |height| shape(height).area().unwrap();
            assert_relative(area(limit + 1e-6), area(limit - 1e-6), 1e-5);
        }
    }

    #[test]
    fn straight_member_can_double_back_on_itself() {
        // Some directions make the turn come out as minus half a circle.
        for (x, y) in [
            (1, 0),
            (-1, 0),
            (0, 1),
            (0, -1),
            (3, 5),
            (-3, 5),
            (3, -5),
            (-3, -5),
            (1, -1),
        ] {
            let (x, y) = (f64::from(x), f64::from(y));
            let unit = x.hypot(y);
            for (end, length) in [(1.0, 6.0), (0.0, 6.0), (-3.0, 9.0)] {
                let at = |distance: f64| (x * distance / unit, y * distance / unit, 1.0);
                let folded = straight(&[at(0.0), at(5.0), at(end)]);
                // The cut tip reaches one height past the point.
                assert_merges(&folded, length, 1e-9);
            }
        }
        let on_grid = straight(&[(0.0, 6.0, 1.0), (3.0, 0.0, 1.0), (2.0, 2.0, 1.0)]);
        assert_merges(&on_grid, 45f64.sqrt() + 1.0, 1e-9);
    }

    #[test]
    fn sharp_curve_with_uneven_heights_keeps_both_ends() {
        // The edges of these cross at the bend. Areas are from a separate, much finer sweep.
        let cases = [
            (
                vec![(1.0, 3.0, 3.0), (0.0, 1.0, 0.5), (2.0, 4.0, 3.75)],
                11.564,
            ),
            (
                vec![(6.0, 7.0, 1.25), (6.0, 8.0, 0.5), (5.0, 3.0, 2.75)],
                9.479,
            ),
            (
                vec![
                    (1.0, 0.0, 3.25),
                    (2.0, 2.0, 3.75),
                    (3.0, 1.0, 1.75),
                    (1.0, 4.0, 3.75),
                ],
                24.880,
            ),
        ];
        for (points, area) in cases {
            assert_relative(smooth(&points).area().unwrap(), area, 0.002);
        }
    }

    #[test]
    fn bend_that_fits_its_leg_exactly_laps() {
        let exact = straight(&[(5.0, 1.0, 0.25), (3.0, 1.0, 2.0), (3.0, 2.0, 0.75)]);
        assert!(laps(&exact));
    }

    #[test]
    fn rejects_a_curve_that_doubles_back() {
        for end in [1.0, 0.0, -3.0] {
            let folded = smooth(&[(0.0, 0.0, 1.0), (5.0, 0.0, 1.0), (end, 0.0, 1.0)]);
            assert!(
                matches!(folded.outline(), Err(ModelError::BendTooTight { .. })),
                "back to {end}: {:?}",
                folded.outline()
            );
        }
    }

    #[test]
    fn a_circle_is_as_wide_as_its_height() {
        let circle = member(CurveType::Circle, &[(3.0, -1.0, 0.5)]);
        assert_eq!(circle.as_circle(), Some((Point { x: 3.0, y: -1.0 }, 0.25)));
        assert_relative(circle.area().unwrap(), PI * 0.25 * 0.25, 2e-3);
        for p in circle.outline().unwrap().boundary {
            assert_relative((p - Point { x: 3.0, y: -1.0 }).length(), 0.25, 1e-12);
        }
        assert_eq!(circle.middles(), Ok(vec![]));
        let profile = HeightProfile::Constant { height: 2.0 };
        assert_eq!(circle.with_height_profile(profile), Ok(circle.clone()));
        assert_eq!(straight(&[(0.0, 0.0, 1.0)]).as_circle(), None);
    }

    const SIDES: [Placement; 2] = [Placement::Left, Placement::Right];

    fn placed(member: &Member, placement: Placement) -> Member {
        Member {
            placement,
            ..member.clone()
        }
    }

    #[test]
    fn placement_puts_one_edge_on_the_line() {
        let beam = straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0)]);
        assert_outline(
            &placed(&beam, Placement::Left),
            &[(0.0, 2.0), (10.0, 2.0), (10.0, 0.0), (0.0, 0.0)],
        );
        assert_outline(
            &placed(&beam, Placement::Right),
            &[(0.0, 0.0), (10.0, 0.0), (10.0, -2.0), (0.0, -2.0)],
        );
    }

    #[test]
    fn placed_corner_keeps_its_edge_on_the_points() {
        let bent = straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, 10.0, 2.0)]);
        // The corner is there once on the inside, and once more on the outside.
        for (placement, area) in SIDES.into_iter().zip([36.0, 44.0]) {
            let bent = placed(&bent, placement);
            let outline = bent.outline().unwrap();
            assert_relative(outline.area(), area, 1e-12);
            assert_eq!(outline.boundary.len(), 6);
            for station in &bent.stations {
                assert!(outline.boundary.contains(&station.position));
            }
        }
    }

    #[test]
    fn placed_arc_is_the_exact_ring_sector() {
        // Drawn clockwise, so left is outside.
        for (placement, [inner, outer]) in SIDES.into_iter().zip([[10.0, 12.0], [8.0, 10.0]]) {
            let arc = placed(&half_circle([2.0; 3]), placement);
            for p in arc.outline().unwrap().boundary {
                let error = (p.length() - inner).abs().min((p.length() - outer).abs());
                assert!(error < 0.005, "radius {}", p.length());
            }
            let area = PI / 2.0 * (outer * outer - inner * inner);
            assert_relative(arc.area().unwrap(), area, 1e-3);
        }
    }

    #[test]
    fn flat_deck_can_have_an_arched_underside() {
        let profile = HeightProfile::Arched {
            ends: 2.0,
            middle: 1.0,
        };
        let deck = placed(
            &straight(&[(0.0, 5.0, 1.0), (12.0, 5.0, 1.0)]),
            Placement::Right,
        );
        let deck = deck.with_height_profile(profile).unwrap();
        assert_relative(deck.area().unwrap(), 12.0 * (1.0 + 1.0 / 3.0), 1e-3);
        let (low, high) = deck.outline().unwrap().bounds();
        assert_eq!((low.y, high.y), (3.0, 5.0));
    }

    #[test]
    fn drawing_backwards_swaps_the_sides() {
        let shapes = [
            straight(&[(0.0, 0.0, 1.0), (10.0, 0.0, 3.0), (10.0, 10.0, 1.0)]),
            half_circle([1.0, 2.0, 1.5]),
        ];
        for shape in shapes {
            let mut backwards = shape.clone();
            backwards.stations.reverse();
            let [left, right] = SIDES.map(|side| placed(&shape, side).area().unwrap());
            let [back_left, back_right] =
                SIDES.map(|side| placed(&backwards, side).area().unwrap());
            assert_relative(back_right, left, 1e-9);
            assert_relative(back_left, right, 1e-9);
            assert!((left / right - 1.0).abs() > 0.01);
        }
    }

    #[test]
    fn axis_is_the_middle_of_the_material_and_middles_stay_on_the_line() {
        let shapes = [
            straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, 10.0, 2.0)]),
            straight(&[(0.0, 0.0, 2.0), (10.0, 0.0, 2.0), (10.0, -10.0, 2.0)]),
        ];
        for shape in shapes {
            for side in SIDES {
                let beside = placed(&shape, side);
                assert_eq!(beside.middles(), shape.middles());
                assert_eq!(beside.path(), shape.axis());
                // Drawn along its middle, it is the same shape.
                let centred = Member {
                    stations: beside.axis().unwrap(),
                    ..shape.clone()
                };
                assert_eq!(centred.stations.len(), 3);
                let expected: Vec<(f64, f64)> = (beside.outline().unwrap().boundary.iter())
                    .map(|p| (p.x, p.y))
                    .collect();
                assert_outline(&centred, &expected);
            }
        }
        // Drawn clockwise, so left is outside. The height is 1 to 2 and 2 to 1.
        let arc = half_circle([1.0, 2.0, 1.0]);
        for (side, away) in SIDES.into_iter().zip([0.5, -0.5]) {
            let axis = placed(&arc, side).axis().unwrap();
            for station in &axis {
                let expected = 10.0 + away * station.height;
                assert_relative(station.position.length(), expected, 1e-3);
            }
            let heights = [0, axis.len() / 2, axis.len() - 1].map(|i| axis[i].height);
            assert_eq!(heights[0], 1.0);
            assert_relative(heights[1], 2.0, 1e-3);
            assert_eq!(heights[2], 1.0);
        }
    }

    #[test]
    fn placed_inside_a_tight_curve_fills_to_its_centre() {
        for height in [9.9, 12.0] {
            let disc = placed(&half_circle([height; 3]), Placement::Right);
            assert_relative(disc.area().unwrap(), PI / 2.0 * 100.0, 1e-3);
        }
        // All the way round, where only a speck is left open.
        let ring = smooth(&[
            (-10.0, 0.0, 9.95),
            (0.0, 10.0, 9.95),
            (10.0, 0.0, 9.95),
            (0.0, -10.0, 9.95),
            (-10.0, 0.0, 9.95),
        ]);
        let disc = placed(&ring, Placement::Right).outline().unwrap();
        assert_eq!(disc.holes.len(), 0);
        assert_relative(disc.area(), PI * 100.0, 1e-3);
    }

    #[test]
    fn axis_stays_in_the_middle_where_the_inside_has_no_room() {
        // The inner edge stops just short of the centre, at a radius of about 0.2. How tightly the
        // curve bends varies by 2%.
        let disc = placed(&half_circle([12.0; 3]), Placement::Right);
        for station in disc.axis().unwrap() {
            assert_relative(station.position.length(), (10.0 + 0.2) / 2.0, 0.03);
        }
        // The edge laps at one of these corners, though a line halfway to it would have room.
        let crowded = straight(&[
            (17.770, 3.255, 1.082),
            (13.442, 4.530, 2.797),
            (18.985, 7.392, 0.492),
            (9.121, 4.380, 1.640),
            (13.329, 7.911, 0.505),
        ]);
        let crowded = placed(&crowded, Placement::Left);
        let outline = crowded.outline().unwrap();
        for station in crowded.axis().unwrap() {
            let outside = outline.distance_to(station.position);
            assert!(outside < 1e-6, "{station:?} is {outside} m outside");
        }
    }

    #[test]
    fn placed_strips_have_the_area_of_the_outline() {
        let shapes = [
            straight(&[(0.0, 0.0, 1.0), (10.0, 0.0, 3.0), (10.0, 10.0, 1.0)]),
            // Its tip is cut off on the outside.
            straight(&[(0.0, 0.0, 1.0), (20.0, 0.0, 1.0), (1.0, 4.0, 1.0)]),
            half_circle([1.0, 2.0, 1.5]),
        ];
        for shape in shapes {
            for side in SIDES {
                let member = placed(&shape, side);
                let strips = member.strips().unwrap();
                let area: f64 = strips.iter().map(strip_area).sum();
                assert_relative(area, member.area().unwrap(), 2e-3);
                for edge in strips.iter().flat_map(|s| [&s.left, &s.right]) {
                    assert!(edge.windows(2).all(|w| w[0].along < w[1].along), "{edge:?}");
                }
            }
        }
    }

    #[test]
    fn placed_member_that_turns_straight_back_goes_around_the_point() {
        for (x, y) in [
            (1.0, 0.0),
            (-1.0, 0.0),
            (0.0, 1.0),
            (0.6, -0.8),
            (-0.6, -0.8),
        ] {
            let at = |distance: f64| (x * distance, y * distance, 1.0);
            for side in SIDES {
                let folded = placed(&straight(&[at(0.0), at(5.0), at(0.0)]), side);
                // One bar on each side of the line, and a tip twice as far out as the edge.
                assert_relative(folded.area().unwrap(), 5.0 + 5.0 + 4.0, 1e-9);
                let strips = folded.strips().unwrap();
                assert!(strips[0].meets(&strips[1]));
            }
        }
    }

    #[test]
    fn placement_of_a_circle_or_a_shape_makes_no_difference() {
        let circle = member(CurveType::Circle, &[(3.0, -1.0, 0.5)]);
        let oval = member(CurveType::Oval, &[(0.0, 0.0, 1.0), (6.0, 1.0, 1.0)]);
        for whole in [circle, oval] {
            for side in SIDES {
                assert_eq!(placed(&whole, side).outline(), whole.outline());
                assert_eq!(placed(&whole, side).strips(), whole.strips());
                assert_eq!(placed(&whole, side).axis(), whole.axis());
                assert_eq!(placed(&whole, side).line_across(), 0.5);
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
                member(CurveType::Circle, &[(0.0, 0.0, 1.0), (1.0, 0.0, 1.0)]),
                ModelError::NotOneCentre,
            ),
            (
                member(CurveType::Circle, &[(0.0, 0.0, 0.0)]),
                ModelError::InvalidHeight,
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
