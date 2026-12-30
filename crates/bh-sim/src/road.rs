//! What the road is: which members it runs over, and what its surface weighs.

use std::ops::Range;

use bh_fea::Mesh;
use bh_model::{ModelError, PartId, ROAD_MASS, Route, Site, Structure, joints};

use crate::overlaps::Overlaps;
use crate::surface::{Side, Way, drivable_sides, find_road, open_sides, steepness};
use crate::sweep::sweep;

/// Rise per metre from which a surface is the end of a member and not a slope to drive on.
pub(crate) const FACE: f64 = 1.9;

/// How much sharper the sharpest bend or step may be if that saves a member, as in [`Way::bends`].
const SMOOTH: f64 = 0.05;

/// The structure with a road for vehicles on this route. If the player marked any member as road,
/// that is the road, wherever it leads. If not, the game picks the members that lead furthest with
/// the least going up and down, and as few of them as that takes. If something stands in the way there, that is road too, so that
/// vehicles stop at it. The pick only depends on the structure as built.
///
/// None are marked if nothing leads on from the ground.
pub fn with_road(
    structure: &Structure,
    site: &Site,
    route: &Route,
) -> Result<Structure, ModelError> {
    let mut structure = structure.clone();
    if structure.members.iter().any(|member| member.road) || structure.members.is_empty() {
        return Ok(structure);
    }
    let count = structure.members.len();
    let mut mesh = Mesh::default();
    let mut elements = Vec::new();
    for shape in (structure.members.iter()).chain(site.anchors.iter().map(|a| &a.body)) {
        let first = mesh.elements.len();
        mesh.append(&sweep(shape, 0)?.mesh);
        elements.push(first..mesh.elements.len());
    }
    let joints = joints(&structure, site).map_err(|error| error.reason)?;
    let index = |part: PartId| match part {
        PartId::Member(member) => member,
        PartId::Anchor(anchor) => count + anchor,
    };
    let overlaps = Overlaps::new(elements.clone(), &joints, |joint| joint.between.map(index));
    let part_of = |element: usize| {
        let part = elements.iter().position(|part| part.contains(&element));
        part.expect("every element is in a part")
    };
    let way_without = |ignored: &[Range<usize>]| {
        find_road(&mesh, &overlaps, &drivable_sides(&mesh, ignored), route)
    };
    let way = way_without(&[]);
    // How much of the way is on each member.
    let mut used = vec![0; count];
    for part in way.road.iter().map(|side| part_of(side.element)) {
        if let Some(used) = used.get_mut(part) {
            *used += 1;
        }
    }
    let mut picked: Vec<usize> = (0..count).filter(|&member| used[member] > 0).collect();
    picked.sort_by_key(|&member| used[member]);
    let others = |picked: &[usize]| -> Vec<Range<usize>> {
        (0..count)
            .filter(|member| !picked.contains(member))
            .map(|member| elements[member].clone())
            .collect()
    };
    // Leaves out what the way only touches, such as an arch that comes up through a deck, if the
    // rest leads as far and as smoothly.
    for member in picked.clone() {
        let rest: Vec<usize> = picked.iter().copied().filter(|&m| m != member).collect();
        let shorter = way_without(&others(&rest));
        if shorter.end >= way.end && roughest(&shorter) <= roughest(&way) + SMOOTH {
            picked = rest;
        }
    }
    picked.extend(way.blocker.map(part_of));
    for member in picked {
        // It can also be the ground.
        if let Some(member) = structure.members.get_mut(member) {
            member.road = true;
        }
    }
    Ok(structure)
}

fn roughest(way: &Way) -> f64 {
    way.bends.iter().fold(0.0, |most, (_, bend)| bend.max(most))
}

/// The sides that a road surface lies on, among those of some elements as built.
pub(crate) fn paved(mesh: &Mesh, elements: Range<usize>) -> Vec<Side> {
    (open_sides(mesh).into_iter())
        .filter(|side| elements.contains(&side.element))
        .filter(|&side| steepness(mesh, side).is_some_and(|slope| slope <= FACE))
        .collect()
}

/// Kilograms of road surface on each element, for each metre of the structure's width.
pub(crate) fn surfacing(mesh: &Mesh) -> Vec<f64> {
    let mut masses = vec![0.0; mesh.elements.len()];
    for side in paved(mesh, 0..mesh.elements.len()) {
        let [a, _, b] = side.nodes(mesh).map(|node| mesh.nodes[node]);
        masses[side.element] += ROAD_MASS * (a[0] - b[0]).hypot(a[1] - b[1]);
    }
    masses
}
