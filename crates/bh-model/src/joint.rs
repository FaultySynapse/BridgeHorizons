//! Where members overlap each other or the ground, and how each overlap is joined.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

use crate::geometry::{intersection, segments_nearest};
use crate::{Member, ModelError, Outline, Point, Site, Structure};

/// Overlaps thinner than this share of the thinner part's height only touch. Curves are drawn as
/// short straight edges, so two that run along each other would otherwise be joined in many slivers.
const TOUCHING: f64 = 0.02;
/// Centrelines closer than this share of the thinner part's height count as meeting. Points placed
/// on a curve are often this far from where the curve is drawn.
const MEETING: f64 = 0.01;
/// A pin on the edge of a joint counts as in it, up to rounding. In metres. A member often ends at its pin.
const ON_THE_EDGE: f64 = 1e-6;

/// Something that can be joined, by its index in the structure or on the site.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PartId {
    Member(usize),
    Anchor(usize),
}

/// PLACEHOLDER: the first two of several types. `Fixed` stands for welded, bolted and embedded
/// joints until they differ (#80).
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum JointType {
    /// Held together all over, as if cast in one piece.
    ///
    /// PLACEHOLDER: what an overlap is until the player chooses (#14).
    #[default]
    Fixed,
    /// Held at one point, and free to turn about it.
    Pinned {
        /// Where the player put the pin. It goes to the default place if there is none, or if it is
        /// no longer in the joint.
        at: Option<Point>,
    },
}

impl JointType {
    /// Game currency for each joint, however large.
    ///
    /// PLACEHOLDER: untuned.
    pub fn cost(self) -> f64 {
        match self {
            Self::Fixed => 500.0,
            Self::Pinned { .. } => 1000.0,
        }
    }
}

/// A player's choice for one joint. Those without one are of the default type.
///
/// It applies to the overlap of the two parts nearest to `near`, however far that is. So it follows
/// the only joint of two parts anywhere, but can jump between several (#79). It waits, without
/// effect, while the two do not overlap.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct JointSetting {
    /// In either order.
    pub between: [PartId; 2],
    /// Tells apart the joints of two parts that overlap in several places.
    pub near: Point,
    pub joint: JointType,
}

/// One place where two parts overlap. Edges that only touch are not joined (#39).
///
/// PLACEHOLDER: where three parts meet there is a joint for each pair of them (#81).
#[derive(Debug, Clone, PartialEq)]
pub struct Joint {
    /// Members come before anchors, and otherwise the lower index comes first.
    pub between: [PartId; 2],
    /// Names this joint in a [`JointSetting`].
    pub near: Point,
    pub joint: JointType,
    /// Where the pin is, or where it would go in a joint of another type.
    pub pin: Point,
    pub region: Outline,
}

/// A part without a possible shape.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PartError {
    pub part: PartId,
    pub reason: ModelError,
}

impl From<PartError> for ModelError {
    fn from(error: PartError) -> Self {
        error.reason
    }
}

/// Every joint of a structure, with itself and with the ground. Anchors are not joined to each
/// other.
pub fn joints(structure: &Structure, site: &Site) -> Result<Vec<Joint>, PartError> {
    let members = (structure.members.iter().enumerate()).map(|(i, m)| (PartId::Member(i), m));
    let anchors = (site.anchors.iter().enumerate()).map(|(i, a)| (PartId::Anchor(i), &a.body));
    let parts = members
        .chain(anchors)
        .map(|(id, body)| Part::new(id, body).map_err(|reason| PartError { part: id, reason }))
        .collect::<Result<Vec<Part>, PartError>>()?;
    let mut joints = Vec::new();
    for (i, a) in parts[..structure.members.len()].iter().enumerate() {
        for b in &parts[i + 1..] {
            joints.extend(joints_between(a, b, &structure.joints));
        }
    }
    Ok(joints)
}

struct Part {
    id: PartId,
    outline: Outline,
    /// Positions along the middle, and the height at each.
    centreline: Vec<(Point, f64)>,
    low: Point,
    high: Point,
}

impl Part {
    fn new(id: PartId, body: &Member) -> Result<Self, ModelError> {
        let outline = body.outline()?;
        let (low, high) = outline.bounds();
        Ok(Self {
            id,
            centreline: body.centreline(),
            low,
            high,
            outline,
        })
    }

    /// The height at the place along it nearest to a point.
    fn height_near(&self, point: Point) -> f64 {
        let distance = |(position, _): &&(Point, f64)| (*position - point).length();
        (self.centreline.iter())
            .min_by(|a, b| distance(a).total_cmp(&distance(b)))
            .map_or(0.0, |&(_, height)| height)
    }

    fn may_reach(&self, other: &Self) -> bool {
        self.low.x <= other.high.x
            && other.low.x <= self.high.x
            && self.low.y <= other.high.y
            && other.low.y <= self.high.y
    }
}

fn joints_between(a: &Part, b: &Part, settings: &[JointSetting]) -> Vec<Joint> {
    if !a.may_reach(b) {
        return Vec::new();
    }
    let height_at = |region: &Outline| {
        let middle = region.centroid();
        a.height_near(middle).min(b.height_near(middle))
    };
    let mut joints: Vec<Joint> = intersection(a.outline.rings(), b.outline.rings())
        .into_iter()
        .map(Outline::from_rings)
        .filter(|region| region.area() > TOUCHING * height_at(region) * region.length())
        .map(|region| Joint {
            between: [a.id, b.id],
            near: region.centroid(),
            joint: JointType::default(),
            pin: default_pin(&region, a, b, MEETING * height_at(&region)),
            region,
        })
        .collect();

    let between = |s: &&JointSetting| s.between == [a.id, b.id] || s.between == [b.id, a.id];
    // The closest matches first, so that each setting and each joint is used once at most.
    let mut matches: Vec<(f64, usize, &JointSetting)> = (settings.iter().filter(between))
        .flat_map(|s| {
            let distance = |joint: &Joint| (joint.near - s.near).length();
            let to_each: Vec<_> = (joints.iter().enumerate())
                .map(|(i, joint)| (distance(joint), i, s))
                .collect();
            to_each
        })
        .collect();
    matches.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut used: Vec<(usize, &JointSetting)> = Vec::new();
    for (_, i, setting) in matches {
        if (used.iter()).any(|&(j, other)| i == j || std::ptr::eq(setting, other)) {
            continue;
        }
        used.push((i, setting));
        let joint = &mut joints[i];
        (joint.near, joint.joint) = (setting.near, setting.joint);
        if let JointType::Pinned { at: Some(at) } = setting.joint
            && joint.region.distance_to(at) <= ON_THE_EDGE
        {
            joint.pin = at;
        }
    }
    joints
}

/// Where the centrelines meet, so that several members that meet at one point turn about that
/// point. If they do not meet in the joint, its middle.
fn default_pin(region: &Outline, a: &Part, b: &Part, meeting: f64) -> Point {
    let middle = region.centroid();
    let to_middle = |p: &Point| (*p - middle).length();
    // Only the steps near the region matter, and a curve has many.
    let (low, high) = region.bounds();
    let near = |part: &Part| -> Vec<(Point, Point)> {
        let apart = |from: f64, to: f64, low: f64, high: f64| {
            from.max(to) < low - 2.0 * meeting || from.min(to) > high + 2.0 * meeting
        };
        (part.centreline.windows(2))
            .map(|s| (s[0].0, s[1].0))
            .filter(|(p, q)| !apart(p.x, q.x, low.x, high.x) && !apart(p.y, q.y, low.y, high.y))
            .collect()
    };
    let (of_a, of_b) = (near(a), near(b));
    let nearest = |p: &Point, q: &Point| -> Ordering { to_middle(p).total_cmp(&to_middle(q)) };
    of_a.iter()
        .flat_map(|&s| (of_b.iter()).filter_map(move |&t| segments_nearest(s, t, meeting, middle)))
        .filter(|&p| region.distance_to(p) <= meeting)
        .min_by(nearest)
        .unwrap_or_else(|| region.inner_point())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Anchor, CurveType, MaterialId, Station};
    use PartId::{Anchor as Ground, Member as Beam};

    fn at(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    fn shape(curve: CurveType, height: f64, points: &[(f64, f64)]) -> Member {
        let station = |&(x, y): &(f64, f64)| Station {
            position: at(x, y),
            height,
        };
        Member {
            material: MaterialId::Steel,
            curve,
            stations: points.iter().map(station).collect(),
        }
    }

    fn straight(points: &[(f64, f64)]) -> Member {
        shape(CurveType::Straight, 1.0, points)
    }

    fn joints_of(members: Vec<Member>, settings: Vec<JointSetting>) -> Vec<Joint> {
        let structure = Structure {
            members,
            joints: settings,
        };
        joints(&structure, &Site::default()).unwrap()
    }

    fn pinned(between: [PartId; 2], near: Point, at: Option<Point>) -> JointSetting {
        JointSetting {
            between,
            near,
            joint: JointType::Pinned { at },
        }
    }

    fn assert_at(actual: Point, expected: Point) {
        let distance = (actual - expected).length();
        assert!(distance < 1e-6, "{actual:?} is not {expected:?}");
    }

    #[test]
    fn overlaps_are_joined_and_touching_edges_are_not() {
        let beam = straight(&[(0.0, 0.0), (10.0, 0.0)]);
        let post = straight(&[(4.0, -5.0), (4.0, 0.0)]);
        let beside = straight(&[(10.0, 0.0), (15.0, 0.0)]);
        let above = straight(&[(0.0, 1.0), (10.0, 1.0)]);
        let found = joints_of(vec![beam, post, beside, above], vec![]);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].between, [Beam(0), Beam(1)]);
        assert_eq!(found[0].joint, JointType::Fixed);
        assert!((found[0].region.area() - 0.5).abs() < 1e-9);
        assert_at(found[0].near, at(4.0, -0.25));
        // The post ends on the middle of the beam.
        assert_at(found[0].pin, at(4.0, 0.0));
    }

    #[test]
    fn a_deep_part_that_rests_on_a_curve_is_not_joined_because_its_ends_are_slender() {
        let arc = |r: f64, ends: f64| {
            let points = [-60f64, -20.0, 20.0, 60.0].map(|degrees| {
                let (sin, cos) = degrees.to_radians().sin_cos();
                (r * sin, r * cos)
            });
            let mut arc = shape(CurveType::Smooth, 1.0, &points);
            (arc.stations[0].height, arc.stations[3].height) = (ends, ends);
            arc
        };
        assert!(joints_of(vec![arc(40.0, 0.25), arc(41.0, 1.0)], vec![]).is_empty());
    }

    #[test]
    fn slender_tips_of_deep_members_are_joined() {
        let tapered = |from: f64, to: f64| {
            let mut member = straight(&[(from, 0.0), (to, 0.0)]);
            (member.stations[0].height, member.stations[1].height) = (4.0, 0.05);
            member
        };
        let tips = vec![tapered(-10.0, 0.1), tapered(10.0, -0.1)];
        assert_eq!(joints_of(tips, vec![]).len(), 1);
    }

    #[test]
    fn a_curve_that_rests_along_an_edge_is_not_joined() {
        // Both follow the same circle, one just outside the other.
        let arc = |r: f64| shape(CurveType::Smooth, 1.0, &[(-r, 0.0), (0.0, r), (r, 0.0)]);
        assert!(joints_of(vec![arc(10.0), arc(11.0)], vec![]).is_empty());
        assert_eq!(joints_of(vec![arc(10.0), arc(10.9)], vec![]).len(), 1);
    }

    #[test]
    fn members_are_joined_to_the_ground_but_anchors_not_to_each_other() {
        let block = |x: f64| Anchor {
            body: shape(CurveType::Straight, 4.0, &[(x, -2.0), (x + 5.0, -2.0)]),
        };
        let site = Site {
            anchors: vec![block(0.0), block(4.0)],
        };
        let structure = Structure::from(vec![straight(&[(2.0, 0.0), (20.0, 0.0)])]);
        let found = joints(&structure, &site).unwrap();
        let between: Vec<_> = found.iter().map(|j| j.between).collect();
        assert_eq!(between, [[Beam(0), Ground(0)], [Beam(0), Ground(1)]]);
        // The middle of where it rests, because the centrelines do not meet.
        assert_at(found[0].pin, at(3.5, -0.25));
    }

    #[test]
    fn members_that_meet_at_a_point_share_their_pin() {
        let members = vec![
            straight(&[(-5.0, 0.0), (5.0, 0.0)]),
            straight(&[(-3.0, -4.0), (0.0, 0.0)]),
            straight(&[(4.0, -4.0), (0.0, 0.0)]),
            shape(
                CurveType::Smooth,
                0.6,
                &[(0.0, 0.0), (3.0, 4.0), (9.0, 5.0)],
            ),
        ];
        let found = joints_of(members, vec![]);
        assert_eq!(found.len(), 6);
        for joint in found {
            assert_at(joint.pin, at(0.0, 0.0));
        }
    }

    #[test]
    fn a_pin_is_always_inside_its_joint() {
        // Lapped along their length: in the middle of the lap.
        let lapped = vec![
            straight(&[(0.0, 0.0), (6.0, 0.0)]),
            straight(&[(4.0, 0.0), (9.0, 0.0)]),
        ];
        assert_at(joints_of(lapped, vec![])[0].pin, at(5.0, 0.0));
        // Also when one is not quite level.
        let lapped = vec![
            straight(&[(0.0, 0.0), (6.0, 0.0)]),
            straight(&[(4.0, 0.0), (9.0, 0.001)]),
        ];
        assert!((joints_of(lapped, vec![])[0].pin - at(5.0, 0.0)).length() < 0.01);
        // The overlap is a thin arc whose middle is outside it.
        let arc = |y: f64| {
            let points = [(-10.0, y), (0.0, y + 10.0), (10.0, y)];
            shape(CurveType::Smooth, 1.0, &points)
        };
        let found = joints_of(vec![arc(0.0), arc(0.3)], vec![]);
        assert_eq!(found.len(), 1);
        assert!(!found[0].region.contains(found[0].near));
        assert!(found[0].region.contains(found[0].pin));
    }

    #[test]
    fn a_setting_stays_with_the_nearest_joint() {
        let beam = || straight(&[(0.0, 0.0), (10.0, 0.0)]);
        // Goes down through the beam, and up again.
        let u = |x: f64| straight(&[(x, 3.0), (x, -4.0), (x + 5.0, -4.0), (x + 5.0, 3.0)]);
        let types = |x: f64, settings: Vec<JointSetting>| {
            let mut found = joints_of(vec![beam(), u(x)], settings);
            found.sort_by(|a, b| a.pin.x.total_cmp(&b.pin.x));
            assert_eq!(found.len(), 2);
            [found[0].joint, found[1].joint]
        };
        let pin = JointType::Pinned { at: None };
        let right = pinned([Beam(1), Beam(0)], at(7.0, 0.0), None);
        for x in [2.0, 3.0, 1.0] {
            assert_eq!(types(x, vec![right]), [JointType::Fixed, pin]);
        }
        // Two settings never land on one joint.
        let further_right = pinned([Beam(0), Beam(1)], at(9.0, 0.0), None);
        assert_eq!(types(2.0, vec![further_right, right]), [pin, pin]);
        // One for parts that do not overlap, or do not exist, waits.
        for between in [[Beam(0), Beam(5)], [Beam(0), Ground(0)]] {
            let idle = pinned(between, at(7.0, 0.0), None);
            assert_eq!(types(2.0, vec![idle]), [JointType::Fixed; 2]);
        }
    }

    #[test]
    fn a_pin_stays_when_a_member_gains_and_loses_points() {
        let post = straight(&[(4.0, -5.0), (4.0, 0.0)]);
        let place = at(4.25, -0.25);
        let setting = pinned([Beam(0), Beam(1)], at(4.0, -0.25), Some(place));
        let pins = |beam: &[(f64, f64)]| -> Vec<Point> {
            let found = joints_of(vec![straight(beam), post.clone()], vec![setting]);
            found.iter().map(|joint| joint.pin).collect()
        };
        for beam in [
            &[(0.0, 0.0), (10.0, 0.0)][..],
            // A bend further along, one at the joint, and more length at an end.
            &[(0.0, 0.0), (6.0, 0.0), (10.0, 3.0)],
            &[(0.0, 0.0), (4.0, 0.0), (10.0, 2.0)],
            &[(-2.0, 0.0), (0.0, 0.0), (10.0, 0.0)],
        ] {
            assert_eq!(pins(beam), [place]);
        }
        // The beam now passes over the post, and the choice waits.
        assert_eq!(pins(&[(0.0, 0.0), (4.0, 3.0), (10.0, 0.0)]), []);
    }

    #[test]
    fn a_pin_goes_where_the_player_put_it_while_that_is_in_the_joint() {
        let pin = |place: Point| {
            let members = vec![
                straight(&[(0.0, 0.0), (10.0, 0.0)]),
                straight(&[(4.0, -5.0), (4.0, 5.0)]),
            ];
            let setting = pinned([Beam(0), Beam(1)], at(4.0, 0.0), Some(place));
            joints_of(members, vec![setting])[0].pin
        };
        assert_eq!(pin(at(4.3, -0.4)), at(4.3, -0.4));
        assert_at(pin(at(4.6, 0.0)), at(4.0, 0.0));
        assert_at(pin(at(f64::NAN, 0.0)), at(4.0, 0.0));
    }

    #[test]
    fn names_the_part_without_a_shape() {
        let structure = Structure::from(vec![straight(&[(0.0, 0.0), (1.0, 0.0)])]);
        let site = Site {
            anchors: vec![Anchor {
                body: straight(&[(0.0, 0.0)]),
            }],
        };
        let expected = PartError {
            part: Ground(0),
            reason: ModelError::TooFewStations,
        };
        assert_eq!(joints(&structure, &site), Err(expected));
    }
}
