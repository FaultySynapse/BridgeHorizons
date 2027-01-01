//! Where members overlap each other or the ground, and how each overlap is joined.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::geometry::{Combine, combine, distance_to_ring, edges, intersection};
use crate::trim::trim;
use crate::{Bond, Material, MaterialId, Member, ModelError, Outline, Point, Site, Structure};
use crate::{JointKind, Supply};

/// Overlaps thinner than this share of the thinner part's height only touch. Curves are drawn as
/// short straight edges, so two that run along each other would otherwise be joined in many slivers.
pub(crate) const TOUCHING: f64 = 0.02;
/// A place this close to the edge of a region counts as inside it. In metres.
pub(crate) const ON_THE_EDGE: f64 = 1e-6;

/// Something that can be joined, by its index in the structure or on the site.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PartId {
    Member(usize),
    Anchor(usize),
}

/// What happens where two parts overlap. `docs/gameplay/building.md` says what each should feel like.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum JointType {
    /// One solid piece, with the material of the overlap there once. Only for similar materials.
    Merged,
    /// Both keep all of their material and are held to each other all over. The bolts themselves
    /// are left out, as if their size and spacing had been chosen well. The ground is only
    /// bolted to a member along the edge, and bears it there.
    Bolted,
    /// One keeps the shared space, and the other is cut back to its edge and glued on there. Where
    /// the glue has let go, they are as in a sliding joint.
    #[serde(rename_all = "camelCase")]
    Glued {
        /// As for [`JointType::Slide`].
        kept: Option<PartId>,
    },
    /// One keeps the shared space, and the other is cut back to its edge. There they push on each
    /// other, but slide along without friction and can lift off.
    #[serde(rename_all = "camelCase")]
    Slide {
        /// Which of the two keeps the space. The circle or else the stiffer one if there is none, or
        /// if it is not one of the two. One that lies wholly inside the other always keeps it.
        kept: Option<PartId>,
    },
    /// They pass each other, and neither knows of the other. With the ground, only where a circle
    /// holds the two together.
    Separate,
}

impl JointType {
    /// Every type that can join members of two materials where nothing is missing, the one it is until
    /// the player chooses first.
    pub fn choices(a: MaterialId, b: MaterialId) -> Vec<Self> {
        if [a, b].iter().any(|m| m.properties().slides_at.is_some()) {
            // Nothing can be bolted to soil. It clings to what is in it.
            return vec![
                Self::Glued { kept: None },
                Self::Slide { kept: None },
                Self::Separate,
            ];
        }
        let mut choices = vec![
            Self::Bolted,
            Self::Glued { kept: None },
            Self::Slide { kept: None },
            Self::Separate,
        ];
        // PLACEHOLDER: only the same material is similar.
        if a == b {
            choices.insert(0, Self::Merged);
        }
        // Wood is joined to wood in one way only.
        // PLACEHOLDER (#226): it is as strong as solid wood, and costs as much as any joint.
        if [a, b] == [MaterialId::Timber; 2] {
            choices.retain(|&choice| choice != Self::Bolted);
        }
        choices
    }

    /// What a player's choice comes to among those that there are, or none if nothing is like it.
    /// Bolts become a merged joint where there are none, as in bridges saved while wood had both.
    fn among(self, choices: &[Self]) -> Option<Self> {
        let has = |joint: Self| choices.iter().any(|choice| choice.is_same_type(joint));
        if has(self) {
            Some(self)
        } else if self == Self::Bolted && has(Self::Merged) {
            Some(Self::Merged)
        } else {
            None
        }
    }

    pub fn kind(self) -> JointKind {
        match self {
            Self::Merged => JointKind::Merged,
            Self::Bolted => JointKind::Bolted,
            Self::Glued { .. } => JointKind::Glued,
            Self::Slide { .. } => JointKind::Slide,
            Self::Separate => JointKind::Separate,
        }
    }

    /// Whether both are of one type, even if set up differently.
    pub fn is_same_type(self, other: Self) -> bool {
        self.kind() == other.kind()
    }

    /// Whether only one of the two keeps the space they share, wherever they are.
    fn cuts_back(self) -> bool {
        match self {
            Self::Glued { .. } | Self::Slide { .. } => true,
            Self::Merged | Self::Bolted | Self::Separate => false,
        }
    }

    /// The one that the player chose to keep the shared space.
    fn chosen_to_keep(self) -> Option<PartId> {
        match self {
            Self::Glued { kept } | Self::Slide { kept } => kept,
            Self::Merged | Self::Bolted | Self::Separate => None,
        }
    }

    /// Game currency for each cubic metre that a joint takes up. That is the area it covers, seen
    /// from the side, times the width of the structure, as for materials. It is the usual price, which
    /// a scenario can change with its [`Supply`].
    ///
    /// PLACEHOLDER: untuned.
    pub(crate) fn cost_per_volume(self) -> f64 {
        match self {
            Self::Merged | Self::Bolted | Self::Glued { .. } | Self::Slide { .. } => 125.0,
            Self::Separate => 0.0,
        }
    }
}

/// A player's choice for one joint. Those without one are of the default type, and so are those
/// whose choice is not one of theirs, but for bolts where there is only a merged joint.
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
    pub region: Outline,
    /// The one that would keep the shared space in a joint where only one does.
    pub kept: PartId,
    /// Where the other one is cut back to, or where a member that is bolted to the ground sits in it, as
    /// straight pieces of the edge of the one that is kept. Empty in other joints.
    pub edge: Vec<[Point; 2]>,
    /// The types it could be. The first is what it is until the player chooses.
    pub choices: Vec<JointType>,
}

impl Joint {
    pub fn is_with_ground(&self) -> bool {
        (self.between.iter()).any(|part| matches!(part, PartId::Anchor(_)))
    }

    /// Game currency for this joint in a structure of this width, at the prices of a site. It goes by
    /// the area that the two share, also where only one of them keeps it.
    pub fn cost(&self, width: f64, supply: &Supply) -> f64 {
        self.cost_per_area(width, supply) * self.region.area()
    }

    /// Game currency for each square metre that the two share, in a structure of this width.
    pub fn cost_per_area(&self, width: f64, supply: &Supply) -> f64 {
        supply.joint_price(self.joint) * width
    }

    /// Whether only one of the two keeps the space they share.
    pub fn cuts_back(&self) -> bool {
        self.joint.cuts_back()
    }

    /// Whether the two only push on each other, and are only held, along an edge. A member that is
    /// bolted to the ground sits in it like that, so that the ground still bears it when the bolts have
    /// failed. Nothing is cut out of the ground for that, and whatever else rests on it there still
    /// does. PLACEHOLDER: so ground that can break is as strong there as if it were whole.
    pub fn meets_along_edge(&self) -> bool {
        self.cuts_back() || self.is_seated()
    }

    fn is_seated(&self) -> bool {
        self.joint == JointType::Bolted && self.is_with_ground() && !self.edge.is_empty()
    }

    /// What holds the two together, if it is something that can fail.
    pub fn bond(&self, a: &Material, b: &Material) -> Option<Bond> {
        match self.joint {
            JointType::Bolted if self.is_seated() => Some(Bond::ANCHOR_BOLTS),
            JointType::Bolted => Some(Bond::bolts(a, b)),
            JointType::Glued { .. } => Some(Bond::glue(a, b)),
            JointType::Merged | JointType::Slide { .. } | JointType::Separate => None,
        }
    }
}

/// Where each member leaves room for the material of others, as shapes that do not overlap.
///
/// Members that are merged at a place are one solid there, and only the first of them keeps its
/// material. That holds for all that are linked by merging, even if two of them are also bolted, so
/// it does not matter in which order they come. The ground keeps its material, and a member its
/// price, however far it reaches into the ground.
pub fn displaced(joints: &[Joint], members: usize) -> Vec<Vec<Outline>> {
    type Region = Vec<Vec<Vec<Point>>>;
    let mut merged: BTreeMap<(usize, usize), Region> = BTreeMap::new();
    // Pairs with a joint that is not merged. All others have nothing to gain from being linked
    // through a third, and looking costs seconds where twenty members meet.
    let mut held_otherwise: BTreeSet<(usize, usize)> = BTreeSet::new();
    for joint in joints {
        let [PartId::Member(a), PartId::Member(b)] = joint.between else {
            continue;
        };
        let pair = (a.min(b), a.max(b));
        if joint.joint == JointType::Merged {
            let region = joint.region.rings().map(<[Point]>::to_vec).collect();
            merged.entry(pair).or_default().push(region);
        } else {
            held_otherwise.insert(pair);
        }
    }
    // Links each two that are merged through others. Once `through` has had its turn, every place
    // that reaches from `a` to `b` by way of it, or of those before it, is in their region.
    let get = |merged: &BTreeMap<_, Region>, a: usize, b: usize| {
        merged.get(&(a.min(b), a.max(b))).cloned()
    };
    for through in 0..members {
        let linked: Vec<(usize, Region)> = (0..members)
            .filter(|&other| other != through)
            .filter_map(|other| Some((other, get(&merged, other, through)?)))
            .collect();
        for (i, (a, to_a)) in linked.iter().enumerate() {
            for (b, to_b) in &linked[i + 1..] {
                if !held_otherwise.contains(&(*a, *b)) {
                    continue;
                }
                let both = combine(to_a, to_b, Combine::Both);
                if !both.is_empty() {
                    let region = merged.entry((*a, *b)).or_default();
                    *region = combine(region, &both, Combine::Either);
                }
            }
        }
    }
    let mut gone = vec![Region::new(); members];
    for ((_, later), region) in &merged {
        gone[*later] = combine(&gone[*later], region, Combine::Either);
    }
    (gone.into_iter())
        .map(|region| region.into_iter().map(Outline::from_rings).collect())
        .collect()
}

/// The space a part gives up to those that keep what they share with it, as shapes that can overlap.
///
/// PLACEHOLDER: where three parts overlap, space can be given up to one that itself gives it up to
/// the third, and then nothing is there (#81).
pub fn cut_back(joints: &[Joint], part: PartId) -> Vec<Outline> {
    (joints.iter())
        .filter(|joint| joint.cuts_back())
        .filter(|joint| joint.between.contains(&part) && joint.kept != part)
        .map(|joint| joint.region.clone())
        .collect()
}

/// The area of each member that is not there, because it leaves room for others.
pub(crate) fn areas_given_up(joints: &[Joint], members: usize) -> Vec<f64> {
    let rings = |outline: &Outline| outline.rings().map(<[Point]>::to_vec).collect();
    (displaced(joints, members).iter().enumerate())
        .map(|(member, displaced)| {
            let displaced: Vec<Vec<Vec<Point>>> = displaced.iter().map(rings).collect();
            (cut_back(joints, PartId::Member(member)).iter())
                .fold(displaced, |all, cut| {
                    combine(&all, &[rings(cut)], Combine::Either)
                })
                .into_iter()
                .map(|region| Outline::from_rings(region).area())
                .sum()
        })
        .collect()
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
    let parts = bodies(structure, site)?;
    let circles: Vec<(PartId, Point)> = (structure.members.iter().zip(&parts))
        .filter(|(_, part)| !part.is_empty())
        .filter_map(|(member, part)| Some((part.id, member.as_circle()?.0)))
        .collect();
    let mut joints = Vec::new();
    for (i, a) in parts[..structure.members.len()].iter().enumerate() {
        for b in &parts[i + 1..] {
            joints.extend(joints_between(
                a,
                b,
                &circles,
                &structure.joints,
                &site.supply,
            ));
        }
    }
    Ok(joints)
}

/// Every member with what is trimmed left out, and then every anchor.
pub(crate) fn bodies(structure: &Structure, site: &Site) -> Result<Vec<Part>, PartError> {
    let mut parts = whole_bodies(structure, site)?;
    trim(&mut parts, &structure.trims);
    Ok(parts)
}

/// The same, as if nothing were trimmed.
pub(crate) fn whole_bodies(structure: &Structure, site: &Site) -> Result<Vec<Part>, PartError> {
    let members = (structure.members.iter().enumerate()).map(|(i, m)| (PartId::Member(i), m));
    let anchors = (site.anchors.iter().enumerate()).map(|(i, a)| (PartId::Anchor(i), &a.body));
    members
        .chain(anchors)
        .map(|(id, body)| Part::new(id, body).map_err(|reason| PartError { part: id, reason }))
        .collect()
}

/// The shape of a member or an anchor.
pub(crate) struct Part {
    pub id: PartId,
    pub material: MaterialId,
    is_circle: bool,
    /// One, unless trimming has left several or none. They do not overlap.
    pub outlines: Vec<Outline>,
    /// Positions along the middle of the material, and the height at each.
    pub middle: Vec<(Point, f64)>,
    low: Point,
    high: Point,
}

impl Part {
    fn new(id: PartId, body: &Member) -> Result<Self, ModelError> {
        let outline = body.outline()?;
        let (low, high) = outline.bounds();
        let mut middle = body.middle()?;
        // One that is wider than long is only as thick as it is long.
        if let Some(shape) = body.as_shape() {
            for (_, height) in &mut middle {
                *height = height.min(shape.length());
            }
        }
        Ok(Self {
            id,
            material: body.material,
            is_circle: body.as_circle().is_some(),
            middle,
            low,
            high,
            outlines: vec![outline],
        })
    }

    pub fn is_empty(&self) -> bool {
        self.outlines.is_empty()
    }

    pub fn area(&self) -> f64 {
        self.outlines.iter().map(Outline::area).sum()
    }

    pub fn rings(&self) -> impl Iterator<Item = &[Point]> + Clone {
        self.outlines.iter().flat_map(Outline::rings)
    }

    /// Each place where it overlaps another part and does not only touch it.
    pub fn overlaps(&self, other: &Self) -> Vec<Outline> {
        if self.is_empty() || other.is_empty() || !self.may_reach(other) {
            return Vec::new();
        }
        (intersection(self.rings(), other.rings()).into_iter())
            .map(Outline::from_rings)
            .filter(|region| {
                let middle = region.centroid();
                let height = self.height_near(middle).min(other.height_near(middle));
                is_thicker(region, height, TOUCHING)
            })
            .collect()
    }

    /// The height at the place along it nearest to a point.
    pub fn height_near(&self, point: Point) -> f64 {
        let distance = |(position, _): &&(Point, f64)| (*position - point).length();
        (self.middle.iter())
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

/// Whether a region is more than a sliver, which is thinner than about this share of a height.
pub(crate) fn is_thicker(region: &Outline, height: f64, share: f64) -> bool {
    region.area() > share * height * region.length()
}

/// `circles` are all circles, with their centres.
fn joints_between(
    a: &Part,
    b: &Part,
    circles: &[(PartId, Point)],
    settings: &[JointSetting],
    supply: &Supply,
) -> Vec<Joint> {
    // One that ignores either of them does not hold the two together.
    let ignores = |circle: PartId, part: &Part| {
        (settings.iter()).any(|setting| {
            setting.joint == JointType::Separate
                && setting.between.contains(&circle)
                && setting.between.contains(&part.id)
        })
    };
    let holding: Vec<Point> = (circles.iter())
        .filter(|(circle, _)| !ignores(*circle, a) && !ignores(*circle, b))
        .map(|&(_, centre)| centre)
        .collect();
    let mut choices = JointType::choices(a.material, b.material);
    choices.retain(|&choice| supply.has_joint(choice));
    let on_ground = matches!(b.id, PartId::Anchor(_));
    // What a circle goes through slides around it, and only the circle holds it together.
    let default = |region: &Outline| {
        if a.is_circle || b.is_circle {
            JointType::Slide { kept: None }
        } else if (holding.iter()).any(|&centre| region.distance_to(centre) <= ON_THE_EDGE) {
            JointType::Separate
        } else {
            choices[0]
        }
    };
    let choices_for = |region: &Outline| -> Vec<JointType> {
        let first = default(region);
        // Nothing ignores the ground, unless a circle holds it there.
        let is_possible = |choice: &JointType| !on_ground || *choice != JointType::Separate;
        let others = (choices.iter().copied())
            .filter(is_possible)
            .filter(|c| !c.is_same_type(first));
        std::iter::once(first).chain(others).collect()
    };
    let stiffness = |part: &Part| part.material.properties().youngs_modulus;
    let stiffer = match (a.is_circle, b.is_circle) {
        (true, false) => a,
        (false, true) => b,
        _ if stiffness(b) > stiffness(a) => b,
        _ => a,
    };
    let mut joints: Vec<Joint> = (a.overlaps(b).into_iter())
        .map(|region| Joint {
            between: [a.id, b.id],
            near: region.centroid(),
            joint: default(&region),
            kept: stiffer.id,
            edge: Vec::new(),
            choices: choices_for(&region),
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
        joint.near = setting.near;
        let Some(chosen) = setting.joint.among(&joint.choices) else {
            continue;
        };
        joint.joint = chosen;
        joint.kept = (chosen.chosen_to_keep())
            .filter(|kept| joint.between.contains(kept))
            .unwrap_or(joint.kept);
    }
    for joint in &mut joints {
        let is_bolted_down = joint.joint == JointType::Bolted && joint.is_with_ground();
        if is_bolted_down {
            joint.kept = a.id;
        }
        if joint.cuts_back() || is_bolted_down {
            let (mut keeps, mut cut) = if joint.kept == a.id { (a, b) } else { (b, a) };
            // Nothing would be left of a part inside the other, so that one makes room instead.
            // Of two that are the same, the player's choice stays.
            let is_inside = |part: &Part| joint.region.area() > (1.0 - TOUCHING) * part.area();
            if is_inside(cut) && !is_inside(keeps) {
                (keeps, cut) = (cut, keeps);
            }
            joint.kept = keeps.id;
            joint.edge = edge_inside(&joint.region, cut.rings());
        }
    }
    joints
}

/// The pieces of the edge of a region that run through a shape, and not along its own edge.
pub(crate) fn edge_inside<'a>(
    region: &Outline,
    shape: impl Iterator<Item = &'a [Point]> + Clone,
) -> Vec<[Point; 2]> {
    let on_the_edge = |p: Point| {
        (shape.clone())
            .map(|ring| distance_to_ring(ring, p))
            .any(|distance| distance < ON_THE_EDGE)
    };
    (region.rings().flat_map(edges))
        .filter(|&(a, b)| !on_the_edge((a + b) * 0.5))
        .map(|(a, b)| [a, b])
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Anchor, CurveType, MaterialId, Placement, Station};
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
            road: false,
            placement: Placement::default(),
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
            ..Structure::default()
        };
        joints(&structure, &Site::default()).unwrap()
    }

    fn separate(between: [PartId; 2], near: Point) -> JointSetting {
        JointSetting {
            between,
            near,
            joint: JointType::Separate,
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
        assert_eq!(found[0].joint, JointType::Merged);
        assert!((found[0].region.area() - 0.5).abs() < 1e-9);
        assert_at(found[0].near, at(4.0, -0.25));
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
    fn members_beside_one_line_touch_and_those_on_one_side_overlap() {
        let beam = |placement| Member {
            placement,
            ..straight(&[(0.0, 0.0), (10.0, 0.0)])
        };
        let (left, right) = (beam(Placement::Left), beam(Placement::Right));
        assert!(joints_of(vec![left.clone(), right], vec![]).is_empty());
        let found = joints_of(vec![left, beam(Placement::Centred)], vec![]);
        assert!((found[0].region.area() - 5.0).abs() < 1e-9);
    }

    #[test]
    fn the_height_nearby_is_looked_up_along_the_middle_of_the_material() {
        // The line turns back over a slender end, but the material of the deep end is there.
        let mut hook = straight(&[(0.0, 0.0), (10.0, 0.0), (10.0, 4.0), (0.0, 4.0)]);
        hook.placement = Placement::Left;
        hook.stations[3].height = 3.0;
        hook.stations[2].height = 3.0;
        let part = Part::new(Beam(0), &hook).unwrap();
        assert!(part.height_near(at(3.0, 1.8)) > 2.5);
        assert!(part.height_near(at(3.0, 0.5)) < 1.5);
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
    fn soil_clings_to_members_and_nothing_can_be_bolted_to_it() {
        let choices = JointType::choices(MaterialId::Timber, MaterialId::Soil);
        assert_eq!(choices[0], JointType::Glued { kept: None });
        assert!(!choices.contains(&JointType::Bolted));
        let [timber, steel, soil] =
            [MaterialId::Timber, MaterialId::Steel, MaterialId::Soil].map(MaterialId::properties);
        let glue = |a, b| Bond::glue(a, b).strength;
        assert_eq!(Some(glue(&timber, &soil)), soil.slides_at);
        assert_eq!(glue(&soil, &timber), glue(&timber, &soil));
        assert!(glue(&timber, &steel) > 100.0 * glue(&timber, &soil));
    }

    #[test]
    fn joints_that_a_site_does_without_are_not_offered_or_chosen() {
        use crate::Fastening::{self, Bolted, Glued, Merged};
        let beam = |material, y| Member {
            material,
            ..straight(&[(0.0, y), (10.0, y)])
        };
        // Steel crosses the ground and timber, and timber crosses timber.
        let structure = |joints| Structure {
            members: vec![
                beam(MaterialId::Steel, 0.0),
                beam(MaterialId::Timber, 0.5),
                beam(MaterialId::Timber, 1.0),
            ],
            joints,
            ..Structure::default()
        };
        let found = |without: &[Fastening], settings| {
            let site = Site {
                anchors: vec![Anchor {
                    body: beam(MaterialId::Concrete, -0.5),
                    goes_on: None,
                }],
                supply: Supply {
                    without_joints: without.to_vec(),
                    ..Supply::default()
                },
                ..Site::default()
            };
            joints(&structure(settings), &site).unwrap()
        };
        let types = |without: &[Fastening]| -> Vec<JointType> {
            let all = found(without, vec![]);
            for joint in &all {
                assert_eq!(joint.joint, joint.choices[0]);
            }
            all.iter().map(|joint| joint.joint).collect()
        };
        let (glued, slide) = (
            JointType::Glued { kept: None },
            JointType::Slide { kept: None },
        );
        let (bolted, merged) = (JointType::Bolted, JointType::Merged);
        assert_eq!(types(&[]), [bolted, bolted, merged]);
        assert_eq!(types(&[Bolted]), [glued, glued, merged]);
        assert_eq!(types(&[Merged]), [bolted, bolted, glued]);
        // The ground still bears what rests on it.
        assert_eq!(types(&[Bolted, Glued, Merged]), [slide; 3]);
        // A choice from elsewhere has no effect.
        let near = found(&[], vec![])[0].near;
        let setting = JointSetting {
            between: found(&[], vec![])[0].between,
            near,
            joint: glued,
        };
        assert_eq!(found(&[], vec![setting])[0].joint, glued);
        assert_eq!(found(&[Glued], vec![setting])[0].joint, bolted);
    }

    #[test]
    fn members_are_joined_to_the_ground_but_anchors_not_to_each_other() {
        let block = |x: f64| Anchor {
            body: shape(CurveType::Straight, 4.0, &[(x, -2.0), (x + 5.0, -2.0)]),
            goes_on: None,
        };
        let site = Site {
            anchors: vec![block(0.0), block(4.0)],
            ..Site::default()
        };
        let structure = Structure::from(vec![straight(&[(2.0, 0.0), (20.0, 0.0)])]);
        let found = joints(&structure, &site).unwrap();
        let between: Vec<_> = found.iter().map(|j| j.between).collect();
        assert_eq!(between, [[Beam(0), Ground(0)], [Beam(0), Ground(1)]]);
    }

    #[test]
    fn a_setting_stays_with_the_nearest_joint() {
        let beam = || straight(&[(0.0, 0.0), (10.0, 0.0)]);
        // Goes down through the beam, and up again.
        let u = |x: f64| straight(&[(x, 3.0), (x, -4.0), (x + 5.0, -4.0), (x + 5.0, 3.0)]);
        let types = |x: f64, settings: Vec<JointSetting>| {
            let mut found = joints_of(vec![beam(), u(x)], settings);
            found.sort_by(|a, b| a.near.x.total_cmp(&b.near.x));
            assert_eq!(found.len(), 2);
            [found[0].joint, found[1].joint]
        };
        let right = separate([Beam(1), Beam(0)], at(7.0, 0.0));
        for x in [2.0, 3.0, 1.0] {
            assert_eq!(
                types(x, vec![right]),
                [JointType::Merged, JointType::Separate]
            );
        }
        // Two settings never land on one joint.
        let further_right = separate([Beam(0), Beam(1)], at(9.0, 0.0));
        let both = types(2.0, vec![further_right, right]);
        assert_eq!(both, [JointType::Separate; 2]);
        // One for parts that do not overlap, or do not exist, waits.
        for between in [[Beam(0), Beam(5)], [Beam(0), Ground(0)]] {
            let idle = separate(between, at(7.0, 0.0));
            assert_eq!(types(2.0, vec![idle]), [JointType::Merged; 2]);
        }
    }

    #[test]
    fn a_choice_stays_when_a_member_gains_and_loses_points() {
        let post = straight(&[(4.0, -5.0), (4.0, 0.0)]);
        let setting = separate([Beam(0), Beam(1)], at(4.0, -0.25));
        let types = |beam: &[(f64, f64)]| -> Vec<JointType> {
            let found = joints_of(vec![straight(beam), post.clone()], vec![setting]);
            found.iter().map(|joint| joint.joint).collect()
        };
        for beam in [
            &[(0.0, 0.0), (10.0, 0.0)][..],
            // A bend further along, one at the joint, and more length at an end.
            &[(0.0, 0.0), (6.0, 0.0), (10.0, 3.0)],
            &[(0.0, 0.0), (4.0, 0.0), (10.0, 2.0)],
            &[(-2.0, 0.0), (0.0, 0.0), (10.0, 0.0)],
        ] {
            assert_eq!(types(beam), [JointType::Separate]);
        }
        // The beam now passes over the post, and the choice waits.
        assert_eq!(types(&[(0.0, 0.0), (4.0, 3.0), (10.0, 0.0)]), []);
    }

    #[test]
    fn similar_materials_merge_and_others_are_bolted_until_the_player_chooses() {
        let cross = |other: MaterialId, choice: Option<JointType>| {
            let beam = straight(&[(0.0, 0.0), (10.0, 0.0)]);
            let mut post = straight(&[(4.0, -5.0), (4.0, 5.0)]);
            post.material = other;
            let setting = |joint| JointSetting {
                between: [Beam(0), Beam(1)],
                near: at(4.0, 0.0),
                joint,
            };
            let mut found = joints_of(vec![beam, post], choice.map(setting).into_iter().collect());
            assert_eq!(found.len(), 1);
            found.remove(0)
        };
        use JointType::{Bolted, Merged, Separate};
        use MaterialId::{Steel, Timber};
        assert_eq!(cross(Steel, None).joint, Merged);
        assert_eq!(cross(Timber, None).joint, Bolted);
        for choice in [Bolted, Separate] {
            assert_eq!(cross(Steel, Some(choice)).joint, choice);
            assert_eq!(cross(Timber, Some(choice)).joint, choice);
        }
        // Chosen while both were of steel, before one of them changed.
        let changed = cross(Timber, Some(Merged));
        assert_eq!(changed.joint, Bolted);
        assert!(!changed.choices.contains(&Merged));
    }

    #[test]
    fn only_what_hangs_on_a_circle_ignores_the_ground() {
        for material in [MaterialId::Concrete, MaterialId::Soil] {
            let mut body = shape(CurveType::Straight, 4.0, &[(-4.0, -2.0), (2.0, -2.0)]);
            body.material = material;
            let site = Site {
                anchors: vec![Anchor {
                    body,
                    goes_on: None,
                }],
                ..Site::default()
            };
            let beam = straight(&[(0.0, -0.5), (10.0, -0.5)]);
            let on_ground = |members: Vec<Member>, joint: JointType| {
                let setting = JointSetting {
                    between: [Beam(0), Ground(0)],
                    near: at(1.0, -0.5),
                    joint,
                };
                let structure = Structure {
                    members,
                    joints: vec![setting],
                    ..Structure::default()
                };
                joints(&structure, &site)
                    .unwrap()
                    .into_iter()
                    .find(|joint| joint.between == [Beam(0), Ground(0)])
                    .unwrap()
            };
            // As in a design that was saved while it could still be chosen.
            let loose = on_ground(vec![beam.clone()], JointType::Separate);
            assert!(!loose.choices.contains(&JointType::Separate));
            assert_eq!(loose.joint, loose.choices[0]);
            let pinned = vec![beam, circle(1.0, -0.5, 0.4)];
            let slide = JointType::Slide { kept: None };
            for joint in [JointType::Separate, slide] {
                let found = on_ground(pinned.clone(), joint);
                assert_eq!(found.joint, joint);
                assert_eq!(found.choices[0], JointType::Separate);
            }
            // The circle has to hold the beam.
            let ignored = separate([Beam(1), Beam(0)], at(1.0, -0.5));
            let structure = Structure {
                members: pinned,
                joints: vec![ignored],
                ..Structure::default()
            };
            let found = joints(&structure, &site).unwrap();
            let of_beam = found.iter().find(|j| j.between == [Beam(0), Ground(0)]);
            assert_ne!(of_beam.unwrap().joint, JointType::Separate);
        }
    }

    #[test]
    fn wood_is_never_bolted_to_wood_and_saved_bolts_there_become_merged() {
        use MaterialId::Timber;
        let of_wood = |member: Member| Member {
            material: Timber,
            ..member
        };
        let beam = || of_wood(straight(&[(0.0, 0.0), (10.0, 0.0)]));
        let post = || of_wood(straight(&[(4.0, -5.0), (4.0, 5.0)]));
        let bolted = JointSetting {
            between: [Beam(0), Beam(1)],
            near: at(4.0, 0.0),
            joint: JointType::Bolted,
        };
        for settings in [vec![], vec![bolted]] {
            let found = joints_of(vec![beam(), post()], settings);
            assert_eq!(found[0].joint, JointType::Merged);
            assert!(!found[0].choices.contains(&JointType::Bolted));
        }
        // Where a pin holds the two, they would pass each other without the player's choice.
        let pin = of_wood(circle(4.0, 0.0, 0.4));
        let with_pin = |settings| joints_of(vec![beam(), post(), pin.clone()], settings)[0].joint;
        assert_eq!(with_pin(vec![]), JointType::Separate);
        assert_eq!(with_pin(vec![bolted]), JointType::Merged);
        // The ground has nothing like it if it is of soil, and bolts of its own if of concrete.
        assert_eq!(
            JointType::Bolted.among(&JointType::choices(Timber, MaterialId::Soil)),
            None
        );
        assert!(JointType::choices(Timber, MaterialId::Concrete).contains(&JointType::Bolted));
    }

    #[test]
    fn only_merged_members_make_room_and_the_ground_never_does() {
        let along = |y: f64| straight(&[(0.0, y), (10.0, y)]);
        let structure = Structure::from(vec![along(0.0), along(0.5)]);
        let ground = Anchor {
            body: along(-0.75),
            goes_on: None,
        };
        let site = Site {
            anchors: vec![ground],
            ..Site::default()
        };
        let mut found = joints(&structure, &site).unwrap();
        assert!(found.iter().all(|j| j.joint == JointType::Merged));
        let areas = |joints: &[Joint]| -> Vec<f64> {
            (displaced(joints, 2).iter())
                .map(|gone| gone.iter().map(Outline::area).sum())
                .collect()
        };
        let [first, second] = areas(&found)[..] else {
            panic!("one for each member");
        };
        assert!(first == 0.0 && (second - 5.0).abs() < 1e-6);
        found[0].joint = JointType::Bolted;
        assert_eq!(areas(&found), [0.0, 0.0]);
    }

    #[test]
    fn a_part_that_slides_is_cut_back_to_the_edge_of_the_one_that_is_kept() {
        // A post that ends in a beam, and goes 0.75 m into it.
        let cross = |other: MaterialId, kept: Option<PartId>| {
            let beam = straight(&[(0.0, 0.0), (10.0, 0.0)]);
            let mut post = straight(&[(4.0, -5.0), (4.0, 0.25)]);
            post.material = other;
            let setting = JointSetting {
                between: [Beam(0), Beam(1)],
                near: at(4.0, 0.0),
                joint: JointType::Slide { kept },
            };
            joints_of(vec![beam, post], vec![setting])
        };
        let length =
            |joint: &Joint| -> f64 { joint.edge.iter().map(|&[a, b]| (b - a).length()).sum() };
        use MaterialId::{Steel, Timber};
        // The stiffer one is kept until the player chooses, and the first of two alike.
        for (other, kept) in [(Steel, None), (Timber, None), (Timber, Some(Ground(0)))] {
            assert_eq!(cross(other, kept)[0].kept, Beam(0));
        }
        let by_beam = cross(Timber, Some(Beam(0)));
        assert!((length(&by_beam[0]) - 1.0).abs() < 1e-9);
        assert_eq!(cut_back(&by_beam, Beam(0)), []);
        assert_eq!(cut_back(&by_beam, Beam(1)), [by_beam[0].region.clone()]);
        // Along both sides of the post and over its end.
        let by_post = cross(Timber, Some(Beam(1)));
        assert!((length(&by_post[0]) - 2.5).abs() < 1e-9);
        assert_eq!(cut_back(&by_post, Beam(1)), []);
        // Glue changes nothing about that.
        let setting = JointSetting {
            between: [Beam(1), Beam(0)],
            near: at(4.0, 0.0),
            joint: JointType::Glued {
                kept: Some(Beam(1)),
            },
        };
        let mut members = vec![straight(&[(0.0, 0.0), (10.0, 0.0)])];
        members.push(straight(&[(4.0, -5.0), (4.0, 0.25)]));
        let glued = joints_of(members, vec![setting]);
        assert_eq!((glued[0].kept, &glued[0].edge), (Beam(1), &by_post[0].edge));
        assert_eq!(cut_back(&glued, Beam(0)), cut_back(&by_post, Beam(0)));
        for (joints, given_up) in [(by_beam, [0.0, 0.75]), (by_post, [0.75, 0.0])] {
            for (area, expected) in areas_given_up(&joints, 2).iter().zip(given_up) {
                assert!((area - expected).abs() < 1e-6, "{area}");
            }
        }
    }

    #[test]
    fn what_is_bolted_to_the_ground_sits_in_it() {
        // Of timber and half in the ground, which is stiffer.
        let mut beam = straight(&[(0.0, 0.0), (10.0, 0.0)]);
        beam.material = MaterialId::Timber;
        let ground = Anchor {
            body: shape(CurveType::Straight, 4.0, &[(-3.0, -2.0), (2.0, -2.0)]),
            goes_on: None,
        };
        let site = Site {
            anchors: vec![ground],
            ..Site::default()
        };
        let found = joints(&Structure::from(vec![beam.clone()]), &site).unwrap();
        assert_eq!(
            (found[0].joint, found[0].kept),
            (JointType::Bolted, Beam(0))
        );
        assert_eq!(cut_back(&found, Beam(0)), []);
        assert_eq!(cut_back(&found, Ground(0)), []);
        assert!(found[0].meets_along_edge());
        // Along its end and underside.
        let seat: f64 = (found[0].edge.iter()).map(|&[a, b]| (b - a).length()).sum();
        assert!((seat - 2.5).abs() < 1e-9, "{seat}");
        // Between members, both keep what they share.
        let post = straight(&[(8.0, -5.0), (8.0, 0.0)]);
        let found = joints_of(vec![beam, post], vec![]);
        assert_eq!(found[0].joint, JointType::Bolted);
        assert!(!found[0].meets_along_edge() && found[0].edge.is_empty());
    }

    fn circle(x: f64, y: f64, diameter: f64) -> Member {
        shape(CurveType::Circle, diameter, &[(x, y)])
    }

    #[test]
    fn what_a_circle_goes_through_slides_around_it_and_ignores_the_rest() {
        let beams = || {
            vec![
                straight(&[(0.0, 0.0), (10.0, 0.0)]),
                straight(&[(5.0, -5.0), (5.0, 5.0)]),
                straight(&[(8.0, -5.0), (8.0, 5.0)]),
            ]
        };
        let members = |x: f64| [beams(), vec![circle(x, 0.0, 0.4)]].concat();
        let types = |x: f64, settings: Vec<JointSetting>| -> Vec<_> {
            (joints_of(members(x), settings).iter())
                .map(|joint| (joint.between, joint.joint, joint.kept))
                .collect()
        };
        let slide = JointType::Slide { kept: None };
        let crossings = |first, second| {
            [
                ([Beam(0), Beam(1)], first, Beam(0)),
                ([Beam(0), Beam(2)], second, Beam(0)),
            ]
        };
        // It goes along when it is moved to another crossing.
        for (x, through, joints) in [
            (5.0, 1, crossings(JointType::Separate, JointType::Merged)),
            (8.0, 2, crossings(JointType::Merged, JointType::Separate)),
        ] {
            let around = [0, through].map(|beam| ([Beam(beam), Beam(3)], slide, Beam(3)));
            let mut expected = [joints, around].concat();
            let mut found = types(x, vec![]);
            let order = |(between, ..): &([PartId; 2], JointType, PartId)| format!("{between:?}");
            expected.sort_by_key(order);
            found.sort_by_key(order);
            assert_eq!(found, expected);
        }
        // The player can still choose otherwise.
        let bolted = JointSetting {
            between: [Beam(0), Beam(1)],
            near: at(5.0, 0.0),
            joint: JointType::Bolted,
        };
        assert_eq!(types(5.0, vec![bolted])[0].1, JointType::Bolted);
        let all = joints_of(members(5.0), vec![]);
        for joint in &all {
            assert_eq!(joint.choices[0], joint.joint);
            assert_eq!(joint.choices.len(), 5);
        }
        // Both beams make room for it, and nobody pays for that space twice.
        let area = circle(0.0, 0.0, 0.4).area().unwrap();
        for given_up in &areas_given_up(&all, 4)[..2] {
            assert!((given_up - area).abs() < 1e-6, "{given_up}");
        }
    }

    #[test]
    fn shapes_stay_simple_where_many_members_merge() {
        let beams = (0..20)
            .map(|i| {
                let (sin, cos) = (f64::from(i) * 9f64.to_radians()).sin_cos();
                straight(&[(-10.0 * cos, -10.0 * sin), (10.0 * cos, 10.0 * sin)])
            })
            .collect();
        let gone = displaced(&joints_of(beams, vec![]), 20);
        let corners: usize = (gone.iter().flatten())
            .map(|gone| gone.rings().map(<[Point]>::len).sum::<usize>())
            .sum();
        // Tens of thousands of slivers would make every edit slow.
        assert!(corners < 1000, "{corners}");
    }

    #[test]
    fn names_the_part_without_a_shape() {
        let structure = Structure::from(vec![straight(&[(0.0, 0.0), (1.0, 0.0)])]);
        let site = Site {
            anchors: vec![Anchor {
                body: straight(&[(0.0, 0.0)]),
                goes_on: None,
            }],
            ..Site::default()
        };
        let expected = PartError {
            part: Ground(0),
            reason: ModelError::TooFewStations,
        };
        assert_eq!(joints(&structure, &site), Err(expected));
    }
}
