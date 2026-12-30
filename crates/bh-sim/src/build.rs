//! Turns a structure on its site into a model for the solver.

use std::collections::BTreeSet;
use std::ops::Range;

use bh_fea::{Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Section};
use bh_model::{
    Joint, Material, Member, ModelError, Outline, PartError, PartId, Point, Site, Structure,
    displaced, joints,
};

use crate::SimError;
use crate::join::{Body, area, close, connect, corners, fuse};
use crate::overlaps::Overlaps;
use crate::road::{paved, surfacing};
use crate::surface::{Side, Ways};
use crate::sweep::{ACROSS, Swept, sweep};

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
    let part_id = |index: usize| match index.checked_sub(member_count) {
        None => PartId::Member(index),
        Some(anchor) => PartId::Anchor(anchor),
    };
    let mut model = Model::default();
    let mut bodies: Vec<Body> = Vec::new();
    let mut parts: Vec<Part> = Vec::new();
    for (index, shape) in shapes.enumerate() {
        let first_section = model.sections.len();
        // Anchors never make room.
        let gone = gone.get(index).map_or(&[][..], Vec::as_slice);
        let (body, laps, densities) =
            mesh_body(shape, gone, &mut model, width).map_err(|reason| {
                blame(PartError {
                    part: part_id(index),
                    reason,
                })
            })?;
        // An anchor is held along one edge, which must be in one piece.
        if let (true, Some(anchor)) = (laps, index.checked_sub(member_count)) {
            return Err(SimError::Anchor { anchor });
        }
        for (other_index, other) in bodies.iter().enumerate() {
            let between = [part_id(other_index), part_id(index)];
            let joints: Vec<&Joint> = joints.iter().filter(|j| j.between == between).collect();
            model.ties.extend(connect(other, &body, &joints, width));
            if model.ties.len() > MAX_TIES {
                return Err(SimError::TooMuchOverlap);
            }
        }
        let (nodes, elements) = (model.mesh.nodes.len(), model.mesh.elements.len());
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
    for anchor in &parts[member_count..] {
        model.supports.extend(hold_right_edge(&model.mesh, anchor));
    }
    let index = |part: PartId| match part {
        PartId::Member(member) => member,
        PartId::Anchor(anchor) => member_count + anchor,
    };
    let elements = parts.iter().map(|part| part.elements.clone()).collect();
    let overlaps = Overlaps::new(elements, &joints, |joint| joint.between.map(index));
    let paved = (parts[..member_count].iter())
        .filter(|part| part.road)
        .flat_map(|part| paved(&model.mesh, part.elements.clone()))
        .collect();
    let parts = Parts {
        all: parts,
        member_count,
        overlaps,
        paved,
    };
    Ok((model, parts))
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

/// Meshes a member or anchor and adds it to the model, not yet joined to any other. Its material is
/// left out in `gone`, where another's takes its place. Also tells whether it lies over itself, and
/// what each of its sections weighs in kg/m³.
fn mesh_body(
    shape: &Member,
    gone: &[Outline],
    model: &mut Model,
    width: f64,
) -> Result<(Body, bool, Vec<f64>), ModelError> {
    let material = shape.material.properties();
    let Swept {
        mesh,
        laps,
        ends_touch,
    } = sweep(shape, 0)?;
    let mut body = Body {
        shares: vec![1.0; mesh.elements.len()],
        mesh,
        first_element: model.mesh.elements.len(),
        youngs_modulus: material.youngs_modulus,
    };
    // The solver refuses a folded mesh, so do not spend time on one.
    if body.mesh.inverted_element().is_none() {
        if laps {
            model.ties.extend(fuse(&mut body, width));
        }
        if ends_touch {
            model.ties.extend(close(&body, width));
        }
    }
    let first_section = model.sections.len();
    let surfacing = if shape.road {
        surfacing(&body.mesh)
    } else {
        vec![0.0; body.mesh.elements.len()]
    };
    // The share of the thickness and the density of each section.
    let mut sections: Vec<(f64, f64)> = Vec::new();
    for e in 0..body.mesh.elements.len() {
        let share = body.shares[e] * (1.0 - share_inside(&body.mesh, e, gone)).max(LEFT_OVER);
        // The surface is spread over the element below it, so that it moves and falls with it.
        let density = material.density + surfacing[e] / (share * area(&corners(&body.mesh, e)));
        let found = (sections.iter()).position(|section| *section == (share, density));
        let section = found.unwrap_or_else(|| {
            sections.push((share, density));
            sections.len() - 1
        });
        body.mesh.elements[e].section = first_section + section;
    }
    let elastic = IsotropicElastic::new(material.youngs_modulus, material.poisson_ratio)
        .expect("every material has usable constants");
    model
        .sections
        .extend(sections.iter().map(|(share, _)| Section {
            material: elastic,
            thickness: width * share,
        }));
    model.mesh.append(&body.mesh);
    let densities = sections.into_iter().map(|(_, density)| density).collect();
    Ok((body, laps, densities))
}

/// How much of an element lies in any of some regions.
fn share_inside(mesh: &Mesh, element: usize, regions: &[Outline]) -> f64 {
    /// Points along each side of the element that are tried.
    const POINTS: usize = 8;
    let corners = mesh.elements[element].nodes.map(|n| mesh.nodes[n]);
    let near: Vec<&Outline> = (regions.iter())
        .filter(|region| {
            let (low, high) = region.bounds();
            let beyond = |c: usize, low: f64, high: f64| {
                corners.iter().all(|p| p[c] < low) || corners.iter().all(|p| p[c] > high)
            };
            !beyond(0, low.x, high.x) && !beyond(1, low.y, high.y)
        })
        .collect();
    if near.is_empty() {
        return 0.0;
    }
    let at = |i: usize| 2.0 * (i as f64 + 0.5) / POINTS as f64 - 1.0;
    let inside = (0..POINTS * POINTS)
        .map(|i| mesh.position(element, [at(i / POINTS), at(i % POINTS)]))
        .filter(|&[x, y]| near.iter().any(|region| region.contains(Point { x, y })))
        .count();
    inside as f64 / (POINTS * POINTS) as f64
}

/// Holds every node along the right edge of a swept mesh.
fn hold_right_edge(mesh: &Mesh, part: &Part) -> Vec<(usize, Axis)> {
    let edge: BTreeSet<usize> = mesh.elements[part.elements.clone()]
        .iter()
        .step_by(ACROSS)
        // The bottom side's corners and the node between them.
        .flat_map(|e| [e.nodes[0], e.nodes[1], e.nodes[4]])
        .collect();
    edge.into_iter()
        .flat_map(|node| [(node, Axis::X), (node, Axis::Y)])
        .collect()
}

fn blame(PartError { part, reason }: PartError) -> SimError {
    match part {
        PartId::Member(member) => SimError::Shape { member, reason },
        PartId::Anchor(anchor) => SimError::Anchor { anchor },
    }
}

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, MaterialId, Point, Station};

    use super::*;

    #[test]
    fn material_a_member_shares_with_itself_weighs_once() {
        let shape = |curve, height: f64, points: &[(f64, f64)]| Member {
            road: false,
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
            let (_, laps, _) = mesh_body(&member, &[], &mut model, 2.0).unwrap();
            assert!(laps);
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
}
