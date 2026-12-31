//! What the road is: which members it runs over, and what its surface weighs.

use std::cmp::Ordering;
use std::ops::Range;

use bh_fea::{Mesh, Vec2};
use bh_model::{
    Member, ModelError, Outline, PartId, Point, ROAD_MASS, Route, Site, Structure, joints, trimmed,
};

use crate::carve::carve;
use crate::overlaps::Overlaps;
use crate::ramps::RampPiece;
use crate::round::{Circle, mesh_shape};
use crate::surface::{Side, Way, drivable_sides, find_road, open_sides, steepness};
use crate::sweep::Swept;

/// Rise per metre from which a surface is the end of a member and not a slope to drive on.
pub(crate) const FACE: f64 = 1.9;

/// How much sharper the sharpest bend or step may be if that saves members, as in [`Way::bends`].
const ROUGHER: f64 = 0.05;
/// How much more the way may go up and down for that, in metres.
const HARDER: f64 = 0.5;

/// The structure with a road for vehicles on this route. If the player marked any member as road,
/// that is the road, wherever it leads. If not, the game picks the members that lead furthest with
/// the least going up and down, without those that the way only touches. If something stands in the
/// way there, that is road too, so that vehicles stop at it. The pick only depends on the structure
/// as built, and not on the order of its members.
///
/// None are marked if nothing leads on from the ground.
///
/// PLACEHOLDER: v only asked that some deck is picked, and that it is predictable.
pub fn with_road(
    structure: &Structure,
    site: &Site,
    route: &Route,
) -> Result<Structure, ModelError> {
    let mut structure = structure.clone();
    if structure.members.iter().any(|member| member.road) || structure.members.is_empty() {
        return Ok(structure);
    }
    // Two ways can be equally good, and then the first member wins. The app does not always ask with
    // the members in the same order.
    let count = structure.members.len();
    let mut order: Vec<usize> = (0..count).collect();
    order.sort_by(|&a, &b| by_shape(&structure.members[a], &structure.members[b]));
    let built = Built::new(&structure, site, &order)?;
    for at in pick(&built, route) {
        structure.members[order[at]].road = true;
    }
    Ok(structure)
}

/// The ramps on small steps along the road of a structure, as built. They are where vehicles find
/// them in a test, and only for drawing.
pub fn ramps(
    structure: &Structure,
    site: &Site,
    route: &Route,
) -> Result<Vec<RampPiece>, ModelError> {
    let structure = with_road(structure, site, route)?;
    let order: Vec<usize> = (0..structure.members.len()).collect();
    let road: Vec<usize> = (order.iter().copied())
        .filter(|&member| structure.members[member].road)
        .collect();
    let way = Built::new(&structure, site, &order)?.way_on(&road, route);
    Ok(way.ramps.pieces())
}

/// The shapes of a structure and its site as built, not joined.
struct Built {
    mesh: Mesh,
    overlaps: Overlaps,
    /// Those of each member, and then of each anchor.
    elements: Vec<Range<usize>>,
    /// How many are members.
    count: usize,
}

impl Built {
    /// With the members in this order.
    fn new(structure: &Structure, site: &Site, order: &[usize]) -> Result<Self, ModelError> {
        let count = order.len();
        let joints = joints(structure, site).map_err(|error| error.reason)?;
        let trimmed = trimmed(structure, site).map_err(|error| error.reason)?;
        let members = order.iter().map(|&member| PartId::Member(member));
        let anchors = (0..site.anchors.len()).map(PartId::Anchor);
        let mut mesh = Mesh::default();
        let mut elements = Vec::new();
        for part in members.chain(anchors) {
            let first = mesh.elements.len();
            let (Swept { mesh: mut body, .. }, cut) =
                mesh_shape(structure, site, &joints, &trimmed, part)?;
            let mut kept = carve(&mut body, &cut).into_iter();
            (body.elements).retain(|_| kept.next().expect("one each"));
            mesh.append(&body);
            elements.push(first..mesh.elements.len());
        }
        let mut place = vec![0; count];
        for (at, &member) in order.iter().enumerate() {
            place[member] = at;
        }
        let index = |part: PartId| match part {
            PartId::Member(member) => place[member],
            PartId::Anchor(anchor) => count + anchor,
        };
        let overlaps = Overlaps::new(elements.clone(), &joints, |joint| joint.between.map(index));
        Ok(Self {
            mesh,
            overlaps,
            elements,
            count,
        })
    }

    /// The way that vehicles take if only these members are road.
    fn way_on(&self, members: &[usize], route: &Route) -> Way {
        let ignored: Vec<Range<usize>> = (0..self.count)
            .filter(|member| !members.contains(member))
            .map(|member| self.elements[member].clone())
            .collect();
        let open = drivable_sides(&self.mesh, &ignored);
        find_road(&self.mesh, &self.overlaps, &open, route)
    }
}

fn by_shape(a: &Member, b: &Member) -> Ordering {
    let numbers = |member: &Member| -> Vec<f64> {
        (member.stations.iter())
            .flat_map(|s| [s.position.x, s.position.y, s.height])
            .chain([member.material.properties().density])
            .chain([member.curve as u8, member.placement as u8].map(f64::from))
            .collect()
    };
    let (a, b) = (numbers(a), numbers(b));
    (a.iter().zip(&b))
        .map(|(a, b)| a.total_cmp(b))
        .find(|order| order.is_ne())
        .unwrap_or(a.len().cmp(&b.len()))
}

/// The members of the best road, by their place in the order.
fn pick(built: &Built, route: &Route) -> Vec<usize> {
    let count = built.count;
    let part_of = |element: usize| {
        let part = (built.elements.iter()).position(|part| part.contains(&element));
        part.expect("every element is in a part")
    };
    let way_on = |members: &[usize]| built.way_on(members, route);
    let all: Vec<usize> = (0..count).collect();
    let way = way_on(&all);
    let mut picked: Vec<usize> = (way.road.iter())
        .map(|side| part_of(side.element))
        .filter(|&part| part < count)
        .collect();
    picked.sort_unstable();
    picked.dedup();
    let roughest = |way: &Way| way.bends.iter().fold(0.0, |most, (_, bend)| bend.max(most));
    // Leaves out what the way only touches, such as an arch that comes up through a deck.
    for member in picked.clone() {
        let rest: Vec<usize> = picked.iter().copied().filter(|&m| m != member).collect();
        let without = way_on(&rest);
        if without.end >= way.end
            && without.effort <= way.effort + HARDER
            && roughest(&without) <= roughest(&way) + ROUGHER
        {
            picked = rest;
        }
    }
    // What stands in the way can also be the ground.
    picked.extend(way.blocker.map(part_of).filter(|&part| part < count));
    picked
}

/// The sides of a part as built that a road surface lies on. Where the part lies over itself, that is
/// only the outermost, and none lies in the places that it leaves to others or in its holes.
pub(crate) fn paved(mesh: &Mesh, left_to_others: &[Outline], holes: &[Circle]) -> Vec<Side> {
    let boxes: Vec<[Vec2; 2]> = (mesh.elements.iter())
        .map(|element| {
            let at = |c: usize| element.nodes.map(|node| mesh.nodes[node][c]);
            let least = |c| at(c).into_iter().fold(f64::INFINITY, f64::min);
            let most = |c| at(c).into_iter().fold(f64::NEG_INFINITY, f64::max);
            [[least(0), least(1)], [most(0), most(1)]]
        })
        .collect();
    let is_covered = |side: Side| {
        let [x, y] = mesh.nodes[side.nodes(mesh)[1]];
        // Just above it, so that it is not in the element below it or next to that.
        let above = [x, y + 1e-6];
        // What is left to others ends at the surface.
        let below = Point { x, y: y - 1e-3 };
        let is_in = |(element, [low, high]): (usize, &[Vec2; 2])| {
            element != side.element
                && (0..2).all(|c| (low[c]..=high[c]).contains(&above[c]))
                && mesh.locate(element, above).is_some()
        };
        boxes.iter().enumerate().any(is_in)
            || (left_to_others.iter()).any(|region| region.contains(below))
    };
    let is_in_hole = |side: Side| {
        let middle = mesh.nodes[side.nodes(mesh)[1]];
        holes.iter().any(|hole| hole.has_on_edge(middle))
    };
    (open_sides(mesh).into_iter())
        .filter(|&side| steepness(mesh, side).is_some_and(|slope| slope <= FACE))
        .filter(|&side| !is_covered(side) && !is_in_hole(side))
        .collect()
}

/// Kilograms of road surface on each element, for each metre of the structure's width.
pub(crate) fn surfacing(mesh: &Mesh, paved: &[Side]) -> Vec<f64> {
    let mut masses = vec![0.0; mesh.elements.len()];
    for side in paved {
        let [a, _, b] = side.nodes(mesh).map(|node| mesh.nodes[node]);
        masses[side.element] += ROAD_MASS * (a[0] - b[0]).hypot(a[1] - b[1]);
    }
    masses
}

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, MaterialId, Placement, Station};

    use super::*;

    #[test]
    fn members_that_only_differ_in_placement_have_an_order() {
        let station = |x: f64| Station {
            position: Point { x, y: 0.0 },
            height: 1.0,
        };
        let member = |placement| Member {
            road: false,
            placement,
            material: MaterialId::Steel,
            curve: CurveType::Straight,
            stations: vec![station(0.0), station(10.0)],
        };
        let (left, right) = (member(Placement::Left), member(Placement::Right));
        assert_eq!(by_shape(&left, &left), Ordering::Equal);
        assert_ne!(by_shape(&left, &right), Ordering::Equal);
        assert_eq!(by_shape(&left, &right), by_shape(&right, &left).reverse());
    }
}
