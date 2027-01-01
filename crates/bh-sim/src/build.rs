//! Turns a structure on its site into a model for the solver.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use bh_fea::{Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Section, Spot, Vec2};
use bh_model::{
    End, Joint, JointType, Material, Member, ModelError, Outline, PartError, PartId, Site,
    Structure, displaced, joints, trimmed,
};

use crate::SimError;
use crate::cables::{cable, hang, split_at_joints};
use crate::carve::{Cut, area, carve, share_inside};
use crate::contact::{Edge, Touching, touch};
use crate::join::{Body, bolt, close, fuse, merge};
use crate::overlaps::Overlaps;
use crate::results::BondState;
use crate::road::{paved, surfacing};
use crate::round::mesh_shape;
use crate::surface::{Side, Ways};
use crate::sweep::{ACROSS, Swept, is_cable};

/// m/s²
pub(crate) const GRAVITY: f64 = 9.81;

/// Limits memory where many members lie on top of each other, to a few hundred MB.
const MAX_TIES: usize = 60_000;

/// The least of its thickness that an element keeps where another member's material takes its place.
/// Too little to notice, and enough to leave its place in the model's stiffness.
const LEFT_OVER: f64 = 1e-3;

/// Where one member is in the solver's model.
pub(crate) struct Part {
    pub material: Material,
    pub nodes: Range<usize>,
    pub elements: Range<usize>,
    /// More than one if the member lies over itself or makes room for others.
    pub sections: Range<usize>,
    /// What each of its sections weighs, in kg/m³, with the road surface that lies on it.
    pub densities: Vec<f64>,
    /// Whether vehicles drive on it.
    pub road: bool,
}

/// What the parts of a model are. The model itself goes to a solver.
pub(crate) struct Parts {
    /// Members in their order in the structure, then anchors.
    all: Vec<Part>,
    member_count: usize,
    overlaps: Overlaps,
    /// The sides of members that a road surface lies on.
    paved: Vec<Side>,
    /// One for each of the model's bonds.
    bonded: Vec<Bonded>,
    /// How many of the model's cables hang free between joints. They come first.
    free_cables: usize,
}

struct Bonded {
    /// Its joint, counted as [`joints`] does.
    joint: usize,
    /// How many spots it had as built.
    spots: usize,
    /// Whether it is only how ground that slides clings to what is in it.
    clings: bool,
}

/// `width` is the out-of-plane size of the structure in metres.
pub(crate) fn build(
    structure: &Structure,
    site: &Site,
    width: f64,
) -> Result<(Model, Parts), SimError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(SimError::InvalidWidth);
    }
    let member_count = structure.members.len();
    let shapes = (structure.members.iter()).chain(site.anchors.iter().map(|a| &a.body));
    let joints = joints(structure, site).map_err(blame)?;
    let gone = displaced(&joints, member_count);
    let trimmed = trimmed(structure, site).map_err(blame)?;
    let part_id = |index: usize| match index.checked_sub(member_count) {
        None => PartId::Member(index),
        Some(anchor) => PartId::Anchor(anchor),
    };
    let mut model = Model::default();
    let mut bodies: Vec<Body> = Vec::new();
    let mut parts: Vec<Part> = Vec::new();
    // The elements that are not cut away.
    let mut sizes = Vec::new();
    let mut kept: Vec<bool> = Vec::new();
    let mut paved: Vec<Side> = Vec::new();
    // The joint that each of the model's bonds is in.
    let mut bonded: Vec<usize> = Vec::new();
    for (index, shape) in shapes.enumerate() {
        let first_section = model.sections.len();
        // Anchors never make room.
        let gone = gone.get(index).map_or(&[][..], Vec::as_slice);
        let part = part_id(index);
        let meshed = mesh_shape(structure, site, &joints, &trimmed, part)
            .and_then(|(swept, cut)| mesh_body(shape, swept, gone, &cut, &mut model, width));
        let Meshed {
            body,
            laps,
            kept: kept_here,
            densities,
            paved: paved_here,
            sizes: sizes_here,
            right,
            ends,
        } = meshed.map_err(|reason| blame(PartError { part, reason }))?;
        kept.extend(kept_here);
        sizes.extend(sizes_here);
        paved.extend(paved_here);
        // An anchor is held along one edge, which must be in one piece.
        if let (true, Some(anchor)) = (laps, index.checked_sub(member_count)) {
            return Err(SimError::Anchor { anchor });
        }
        for (other_index, other) in bodies.iter().enumerate() {
            let between = [part_id(other_index), part_id(index)];
            let (numbers, joints): (Vec<usize>, Vec<&Joint>) = (joints.iter().enumerate())
                .filter(|(_, joint)| joint.between == between)
                .unzip();
            model.ties.extend(merge(other, &body, &joints, width));
            for (joint, bond) in bolt(other, &body, &joints, width) {
                model.bonds.push(bond);
                bonded.push(numbers[joint]);
            }
            if model.all_ties().count() > MAX_TIES {
                return Err(SimError::TooMuchOverlap);
            }
        }
        let (nodes, elements) = (model.mesh.nodes.len(), model.mesh.elements.len());
        if index >= member_count {
            let first = nodes - body.mesh.nodes.len();
            let held = right.iter().map(|node| first + node);
            (model.supports).extend(held.flat_map(|node| [(node, Axis::X), (node, Axis::Y)]));
            if let Some(end) = site.anchors[index - member_count].goes_on {
                let [start, last] = &ends;
                let back = match end {
                    End::Start => [&start[..], &[]],
                    End::End => [&[], &last[..]],
                    End::Both => [&start[..], &last[..]],
                };
                let back = back
                    .into_iter()
                    .flatten()
                    .filter(|node| !right.contains(node));
                (model.supports).extend(back.map(|node| (first + node, Axis::X)));
            }
        } else if shape.as_circle().is_some()
            && !body.mesh.elements.is_empty()
            && is_free_to_turn(part, &joints)
        {
            model.rollers.push(body.first_element);
        }
        parts.push(Part {
            material: shape.material.properties(),
            nodes: nodes - body.mesh.nodes.len()..nodes,
            elements: elements - body.mesh.elements.len()..elements,
            sections: first_section..model.sections.len(),
            densities,
            road: shape.road,
        });
        bodies.push(body);
    }
    drop_offcuts(&model, &parts, &bodies, member_count, &sizes, &mut kept);
    for (joint, edge) in edges(&model, &bodies, &joints, member_count, &kept, width) {
        model.contacts.extend(edge.contacts);
        if let Some(bond) = edge.bond {
            model.bonds.push(bond);
            bonded.push(joint);
        }
    }
    remove_elements(&mut model, &mut parts, &mut paved, &kept);
    // Bolts through a part that is cut away there hold nothing, and never did.
    let mut has_spots = model.bonds.iter().map(|bond| !bond.spots.is_empty());
    bonded.retain(|_| has_spots.next().expect("one for each bond"));
    model.bonds.retain(|bond| !bond.spots.is_empty());
    let free_cables = split_at_joints(&mut model);
    let index = |part: PartId| match part {
        PartId::Member(member) => member,
        PartId::Anchor(anchor) => member_count + anchor,
    };
    let elements = parts.iter().map(|part| part.elements.clone()).collect();
    let overlaps = Overlaps::new(elements, &joints, |joint| joint.between.map(index));
    let slides = |part: PartId| parts[index(part)].material.slides_at.is_some();
    let bonded = (bonded.into_iter().zip(&model.bonds))
        .map(|(joint, bond)| Bonded {
            joint,
            spots: bond.spots.len(),
            clings: joints[joint].between.into_iter().any(slides),
        })
        .collect();
    let parts = Parts {
        all: parts,
        member_count,
        overlaps,
        paved,
        free_cables,
        bonded,
    };
    Ok((model, parts))
}

/// Whether nothing holds a circle to what it goes through.
fn is_free_to_turn(circle: PartId, joints: &[Joint]) -> bool {
    let around = joints.iter().filter(|j| j.between.contains(&circle));
    (around.map(|joint| joint.joint))
        .all(|joint| matches!(joint, JointType::Slide { .. } | JointType::Separate))
}

/// How the parts of each joint that meet along an edge are held to each other, with its number.
fn edges(
    model: &Model,
    bodies: &[Body],
    joints: &[Joint],
    member_count: usize,
    kept: &[bool],
    width: f64,
) -> Vec<(usize, Edge)> {
    let body_of = |part: PartId| match part {
        PartId::Member(member) => &bodies[member],
        PartId::Anchor(anchor) => &bodies[member_count + anchor],
    };
    let touching = |part: PartId| {
        let body = body_of(part);
        Touching::new(&body.mesh, body.first_element, body.material, kept)
    };
    // The space that a part leaves to others in all joints but one.
    let gives_up = |part: PartId, but: usize| -> Vec<&Outline> {
        (joints.iter().enumerate())
            .filter(|(other, joint)| *other != but && joint.cuts_back())
            .filter(|(_, joint)| joint.between.contains(&part) && joint.kept != part)
            .map(|(_, joint)| &joint.region)
            .collect()
    };
    (joints.iter().enumerate())
        .filter(|(_, joint)| joint.meets_along_edge())
        .map(|(number, joint)| {
            let [a, b] = joint.between;
            let cut_part = if joint.kept == a { b } else { a };
            let (kept, cut) = (touching(joint.kept), touching(cut_part));
            let gone = [joint.kept, cut_part].map(|part| gives_up(part, number));
            (number, touch(&model.mesh, joint, &kept, &cut, &gone, width))
        })
        .collect()
}

/// Leaves out what a cut separates from the rest of a part: ends of a member shorter than it is
/// deep or much thinner, and pieces of the ground that no longer reach down to where it is held.
/// `sizes` are the areas of the elements before the cut.
fn drop_offcuts(
    model: &Model,
    parts: &[Part],
    bodies: &[Body],
    member_count: usize,
    sizes: &[f64],
    kept: &mut [bool],
) {
    /// A piece whose elements have less than this share of their size left is a sliver.
    const THIN: f64 = 0.35;
    let held: BTreeSet<usize> = model.supports.iter().map(|&(node, _)| node).collect();
    for (index, part) in parts.iter().enumerate() {
        if part.elements.clone().all(|e| kept[e]) {
            continue;
        }
        let size = |piece: &[usize]| piece.iter().map(|&e| area(&model.mesh, e)).sum::<f64>();
        // Trimming can have made several already, which the cut may not even reach.
        let before = pieces(&model.mesh, part.elements.clone());
        let after = (before.iter()).filter(|piece| piece.iter().any(|&e| !kept[e]));
        let after = after.flat_map(|piece| {
            let pieces = pieces(&model.mesh, piece.iter().copied().filter(|&e| kept[e]));
            let largest = pieces.iter().map(|piece| size(piece)).fold(0.0, f64::max);
            (pieces.into_iter()).map(move |piece| (piece, largest))
        });
        for (piece, largest) in after.collect::<Vec<_>>() {
            let nodes = piece.iter().flat_map(|&e| model.mesh.elements[e].nodes);
            let stays = if index < member_count {
                let before: f64 = piece.iter().map(|&e| sizes[e]).sum();
                let square = if bodies[index].across == ACROSS {
                    (ACROSS * ACROSS) as f64 * before / piece.len() as f64
                } else {
                    // The elements of a cable are as high as it is deep, and of any length.
                    (piece.iter().map(|&e| height(&model.mesh, e).powi(2)))
                        .fold(f64::INFINITY, f64::min)
                };
                size(&piece) >= square.max(THIN * before).min(largest)
            } else {
                // One node alone would let it turn.
                let on_ground: BTreeSet<usize> = nodes.filter(|node| held.contains(node)).collect();
                on_ground.len() > 1
            };
            if !stays {
                piece.into_iter().for_each(|e| kept[e] = false);
            }
        }
    }
}

/// How high a swept element is, from its right edge to its left.
fn height(mesh: &Mesh, element: usize) -> f64 {
    let [a, b, c, d] = [0, 1, 2, 3].map(|corner| mesh.nodes[mesh.elements[element].nodes[corner]]);
    let length = |a: Vec2, b: Vec2| (b[0] - a[0]).hypot(b[1] - a[1]);
    f64::midpoint(length(a, d), length(b, c))
}

/// Elements in groups that share sides.
pub(crate) fn pieces(mesh: &Mesh, elements: impl Iterator<Item = usize>) -> Vec<Vec<usize>> {
    let mut left: BTreeSet<usize> = elements.collect();
    let mut at_node: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let sides = |e: usize| -> [usize; 4] {
        let [_, _, _, _, sides @ ..] = mesh.elements[e].nodes;
        sides
    };
    for &e in &left {
        for node in sides(e) {
            at_node.entry(node).or_default().push(e);
        }
    }
    let mut pieces = Vec::new();
    while let Some(first) = left.pop_first() {
        let mut piece = vec![first];
        let mut done = 0;
        while let Some(&e) = piece.get(done) {
            done += 1;
            for other in sides(e).iter().flat_map(|n| &at_node[n]) {
                if left.remove(other) {
                    piece.push(*other);
                }
            }
        }
        pieces.push(piece);
    }
    pieces
}

/// Takes elements out of a model, with every node that is left without one.
fn remove_elements(model: &mut Model, parts: &mut [Part], paved: &mut Vec<Side>, kept: &[bool]) {
    // How many are left before each, so also the new number of each that is left.
    let count = |flags: &[bool]| -> Vec<usize> {
        let mut next = 0;
        let mut before: Vec<usize> = (flags.iter())
            .map(|&flag| {
                let number = next;
                next += usize::from(flag);
                number
            })
            .collect();
        before.push(next);
        before
    };
    let mut is_used = vec![false; model.mesh.nodes.len()];
    model.rollers.retain(|&element| kept[element]);
    for (element, _) in model
        .mesh
        .elements
        .iter()
        .zip(kept)
        .filter(|(_, kept)| **kept)
    {
        element.nodes.iter().for_each(|&n| is_used[n] = true);
    }
    let (new_node, new_element) = (count(&is_used), count(kept));

    let mut keeps = is_used.iter();
    model
        .mesh
        .nodes
        .retain(|_| *keeps.next().expect("one each"));
    let mut keeps = kept.iter();
    model
        .mesh
        .elements
        .retain(|_| *keeps.next().expect("one each"));
    for element in &mut model.mesh.elements {
        element.nodes = element.nodes.map(|n| new_node[n]);
    }
    model.supports.retain(|&(node, _)| is_used[node]);
    for (node, _) in &mut model.supports {
        *node = new_node[*node];
    }
    paved.retain(|side| kept[side.element]);
    for side in paved {
        side.element = new_element[side.element];
    }
    model
        .ties
        .retain(|tie| kept[tie.a.element] && kept[tie.b.element]);
    for bond in &mut model.bonds {
        (bond.spots).retain(|Spot { tie, .. }| kept[tie.a.element] && kept[tie.b.element]);
    }
    let of_bonds = model.bonds.iter_mut().flat_map(|bond| &mut bond.spots);
    for tie in (model.ties.iter_mut()).chain(of_bonds.map(|spot| &mut spot.tie)) {
        tie.a.element = new_element[tie.a.element];
        tie.b.element = new_element[tie.b.element];
    }
    for roller in &mut model.rollers {
        *roller = new_element[*roller];
    }
    for contact in &mut model.contacts {
        for point in &mut contact.points {
            point.element = new_element[point.element];
        }
        for (element, _) in &mut contact.line {
            *element = new_element[*element];
        }
    }
    for cable in &mut model.cables {
        cable.elements.retain(|&(element, _)| kept[element]);
        for (element, _) in &mut cable.elements {
            *element = new_element[*element];
        }
    }
    for part in parts {
        part.nodes = new_node[part.nodes.start]..new_node[part.nodes.end];
        part.elements = new_element[part.elements.start]..new_element[part.elements.end];
    }
}

impl Parts {
    /// The material of each of the model's sections.
    pub fn section_materials(&self) -> Vec<Material> {
        (self.all.iter())
            .flat_map(|part| part.sections.clone().map(|_| part.material))
            .collect()
    }

    /// What each of the model's sections weighs, in kg/m³.
    pub fn section_densities(&self) -> Vec<f64> {
        (self.all.iter())
            .flat_map(|part| part.densities.iter().copied())
            .collect()
    }

    /// The model's sections that members use. Those of anchors come after.
    pub fn member_sections(&self) -> Range<usize> {
        0..self.members().last().map_or(0, |part| part.sections.end)
    }

    /// Members in their order in the structure, then anchors.
    pub fn all(&self) -> &[Part] {
        &self.all
    }

    pub fn members(&self) -> &[Part] {
        &self.all[..self.member_count]
    }

    /// The model's elements that are ground.
    pub fn ground_elements(&self) -> Range<usize> {
        let end = |parts: &[Part]| parts.last().map_or(0, |part| part.elements.end);
        end(self.members())..end(&self.all)
    }

    /// The nodes of those as built, without the copies that breaks make.
    pub fn ground_nodes(&self) -> Range<usize> {
        let end = |parts: &[Part]| parts.last().map_or(0, |part| part.nodes.end);
        end(self.members())..end(&self.all)
    }

    /// What vehicles can drive on: members that are road, and the ground.
    pub fn ways(&self) -> Ways {
        Ways {
            overlaps: self.overlaps.clone(),
            ignored: (self.members().iter())
                .filter(|part| !part.road)
                .map(|part| part.elements.clone())
                .collect(),
        }
    }

    /// The nodes along the road surface, in pairs that lie next to each other. The mesh must be that
    /// of the model built with these parts, though it may have broken since.
    pub fn along_road(&self, mesh: &Mesh) -> Vec<[usize; 2]> {
        (self.paved.iter())
            .flat_map(|side| {
                let [a, middle, b] = side.nodes(mesh);
                [[a, middle], [middle, b]]
            })
            .collect()
    }

    /// How each bond of the model fares, as it is now. `used` is how much each takes.
    pub fn bonds(&self, model: &Model, used: &[f64]) -> Vec<BondState> {
        (self.bonded.iter())
            .zip(&model.bonds)
            .zip(used)
            .map(|((bonded, bond), &used)| BondState {
                joint: bonded.joint,
                used,
                left: bond.spots.len() as f64 / bonded.spots as f64,
                clings: bonded.clings,
            })
            .collect()
    }

    /// Which of them pass each other.
    pub fn overlaps(&self) -> &Overlaps {
        &self.overlaps
    }

    /// The weight of everything. The model must be the one built with these parts,
    /// though it may have broken since.
    pub fn weight(&self, model: &Model) -> Loads {
        let densities = self.section_densities();
        let mut weight = Loads::new(model);
        weight
            .body(model, |e| {
                let density = densities[model.mesh.elements[e].section];
                [0.0, -density * GRAVITY]
            })
            .expect("densities are finite and the loads belong to this model");
        weight
    }

    /// The same, but for the weight of cables, which is where they are held. For when large movement
    /// does not count.
    pub fn weight_as_held(&self, model: &Model) -> Loads {
        let densities = self.section_densities();
        let density = |e: usize| densities[model.mesh.elements[e].section];
        let cables = model.cables[..self.free_cables].iter();
        let hanging: BTreeSet<usize> = cables.flat_map(|c| &c.elements).map(|&(e, _)| e).collect();
        let mut weight = Loads::new(model);
        let own = |e| {
            if hanging.contains(&e) {
                0.0
            } else {
                density(e)
            }
        };
        (weight.body(model, |e| [0.0, -own(e) * GRAVITY]))
            .expect("densities are finite and the loads belong to this model");
        hang(model, self.free_cables, density, &mut weight);
        weight
    }

    /// Says which member the solver's complaint is about.
    pub fn explain(&self, error: FeaError) -> SimError {
        let (index, on_member): (_, fn(usize) -> SimError) = match error {
            FeaError::InvertedElement { element } => (
                self.all.iter().position(|p| p.elements.contains(&element)),
                |member| SimError::Unmeshable { member },
            ),
            FeaError::Unstable { node } => (
                self.all.iter().position(|p| p.nodes.contains(&node)),
                |member| SimError::NotHeld { member },
            ),
            FeaError::TooFlexible { node } => (
                self.all.iter().position(|p| p.nodes.contains(&node)),
                |member| SimError::TooSlender { member },
            ),
            FeaError::InvalidNumber => return SimError::OutOfRange,
            FeaError::MissingReference | FeaError::UnusedNode { .. } => {
                unreachable!("the model is built from valid shapes: {error}")
            }
        };
        let index = index.expect("every node and element belongs to a part");
        match index.checked_sub(self.member_count) {
            None => on_member(index),
            Some(anchor) => SimError::Anchor { anchor },
        }
    }
}

struct Meshed {
    body: Body,
    /// Whether it lies over itself.
    laps: bool,
    /// Which of its elements a cut leaves. All are still there.
    kept: Vec<bool>,
    /// What each of its sections weighs, in kg/m³.
    densities: Vec<f64>,
    /// The sides that a road surface lies on.
    paved: Vec<Side>,
    /// The areas that its elements had before the cut.
    sizes: Vec<f64>,
    /// The nodes along its right edge.
    right: Vec<usize>,
    /// The nodes along its ends, as in [`Swept`].
    ends: [Vec<usize>; 2],
}

/// Meshes a member or anchor and adds it to the model, not yet joined to any other. Its material is
/// left out in `gone`, where another's takes its place.
fn mesh_body(
    shape: &Member,
    swept: Swept,
    gone: &[Outline],
    cut: &Cut,
    model: &mut Model,
    width: f64,
) -> Result<Meshed, ModelError> {
    let material = shape.material.properties();
    let Swept {
        mut mesh,
        across,
        grid_nodes,
        laps,
        ends_touch,
        right,
        ends,
        holes,
    } = swept;
    let first_element = model.mesh.elements.len();
    // No road lies inside what keeps the space, nor on the side that a cut or a hole makes.
    let mut paved = if shape.road {
        paved(&mesh, &cut.regions, &holes)
    } else {
        Vec::new()
    };
    let sizes = (0..mesh.elements.len()).map(|e| area(&mesh, e)).collect();
    let kept = carve(&mut mesh, cut);
    let mut body = Body {
        shares: vec![1.0; mesh.elements.len()],
        mesh,
        across,
        first_element,
        material,
    };
    // The solver refuses a folded mesh, so do not spend time on one.
    if (0..kept.len()).all(|e| !kept[e] || !body.mesh.is_inverted(e)) {
        if laps {
            model.ties.extend(fuse(&mut body, width));
        }
        if ends_touch {
            model.ties.extend(close(&body, width));
        }
    }
    let first_section = model.sections.len();
    let surfacing = surfacing(&body.mesh, &paved);
    for side in &mut paved {
        side.element += first_element;
    }
    // The share of the thickness and the density of each section.
    let mut sections: Vec<(f64, f64)> = Vec::new();
    for e in 0..body.mesh.elements.len() {
        let share = body.shares[e] * (1.0 - share_inside(&body.mesh, e, gone)).max(LEFT_OVER);
        // The surface is spread over the element below it, so that it moves and falls with it.
        let density = material.density + surfacing[e] / (share * area(&body.mesh, e));
        let found = (sections.iter()).position(|section| *section == (share, density));
        let section = found.unwrap_or_else(|| {
            sections.push((share, density));
            sections.len() - 1
        });
        body.mesh.elements[e].section = first_section + section;
    }
    // More ground on both sides keeps soil from getting thicker.
    let elastic = if material.slides_at.is_some() {
        IsotropicElastic::in_plane_strain
    } else {
        IsotropicElastic::new
    };
    let elastic = elastic(material.youngs_modulus, material.poisson_ratio)
        .expect("every material has usable constants");
    model
        .sections
        .extend(sections.iter().map(|(share, _)| Section {
            material: elastic,
            thickness: width * share,
        }));
    model.mesh.append(&body.mesh);
    if is_cable(shape) {
        // Finer elements around a circle stay solid, like the fitting at the eye of a real cable.
        let is_in_grid = |e: &usize| body.mesh.elements[*e].nodes.iter().all(|&n| n < grid_nodes);
        let elements = (0..body.mesh.elements.len()).filter(is_in_grid);
        (model.cables).push(cable(&model.mesh, elements.map(|e| first_element + e)));
    }
    Ok(Meshed {
        body,
        laps,
        kept,
        densities: sections.into_iter().map(|(_, density)| density).collect(),
        paved,
        sizes,
        right,
        ends,
    })
}

fn blame(PartError { part, reason }: PartError) -> SimError {
    match part {
        PartId::Member(member) => SimError::Shape { member, reason },
        PartId::Anchor(anchor) => SimError::Anchor { anchor },
    }
}

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, JointSetting, MaterialId, Placement, Point, Station};

    use super::*;
    use crate::sweep::sweep;

    #[test]
    fn material_a_member_shares_with_itself_weighs_once() {
        let shape = |curve, height: f64, points: &[(f64, f64)]| Member {
            road: false,
            placement: Placement::default(),
            material: MaterialId::Timber,
            curve,
            stations: (points.iter())
                .map(|&(x, y)| Station {
                    position: Point { x, y },
                    height,
                })
                .collect(),
        };
        use CurveType::{Smooth, Straight};
        let crossing = [(-4.0, 0.0), (6.0, 0.0), (6.0, 6.0), (2.0, 6.0), (2.0, -4.0)];
        let ring = [(0.0, 0.0), (5.0, 5.0), (0.0, 10.0), (-5.0, 5.0), (0.0, 0.0)];
        let chamfer = [(0.0, 0.0), (9.0, 0.0), (10.0, 1.0), (10.0, 10.0)];
        let coil = [
            (0.0, 0.0),
            (5.0, 5.0),
            (0.0, 10.0),
            (-5.0, 5.0),
            (0.0, 0.5),
            (5.0, 4.0),
        ];
        for member in [
            shape(Straight, 1.0, &crossing),
            shape(Smooth, 1.0, &ring),
            shape(Straight, 4.0, &chamfer),
            shape(Smooth, 1.0, &coil),
        ] {
            let mut model = Model::default();
            let swept = sweep(&member, 0, &[]).unwrap();
            let cut = Cut::default();
            let meshed = mesh_body(&member, swept, &[], &cut, &mut model, 2.0).unwrap();
            assert!(meshed.laps);
            let volume: f64 = (model.mesh.elements.iter())
                .map(|e| {
                    let [a, b, c, d] = [0, 1, 2, 3].map(|i| model.mesh.nodes[e.nodes[i]]);
                    let area = (c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0]);
                    area / 2.0 * model.sections[e.section].thickness
                })
                .sum();
            let expected = member.area().unwrap() * 2.0;
            assert!(
                (volume / expected - 1.0).abs() < 0.01,
                "{volume} != {expected}"
            );
        }
    }
    #[test]
    fn cables_keep_their_elements_when_others_are_cut_away() {
        let straight = |material, points: [(f64, f64); 2], height| Member {
            road: false,
            placement: Placement::default(),
            material,
            curve: CurveType::Straight,
            stations: (points.into_iter())
                .map(|(x, y)| Station {
                    position: Point { x, y },
                    height,
                })
                .collect(),
        };
        // The steel cuts a hole along the timber, and the cable is cut where it meets the steel.
        let members = vec![
            straight(MaterialId::Timber, [(-5.0, 0.0), (5.0, 0.0)], 1.0),
            straight(MaterialId::Steel, [(-8.0, 0.0), (3.0, 0.0)], 0.4),
            straight(MaterialId::Cable, [(-7.0, 0.0), (-7.0, 6.0)], 0.1),
        ];
        let mut structure = Structure::from(members);
        for (between, x) in [([0, 1], 0.0), ([1, 2], -7.0)] {
            structure.joints.push(JointSetting {
                between: between.map(PartId::Member),
                near: Point { x, y: 0.0 },
                joint: JointType::Glued { kept: None },
            });
        }
        let whole: usize = (structure.members.iter())
            .map(|member| sweep(member, 0, &[]).unwrap().mesh.elements.len())
            .sum();
        let (model, parts) = build(&structure, &Site::default(), 4.0).unwrap();
        assert!(model.mesh.elements.len() < whole - 5);
        let mut elements: Vec<usize> = (model.cables.iter())
            .flat_map(|cable| cable.elements.iter().map(|&(element, _)| element))
            .collect();
        elements.sort_unstable();
        let expected: Vec<usize> = parts.all[2].elements.clone().collect();
        assert_eq!(elements, expected);
    }
}
