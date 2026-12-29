//! Turns a structure on its site into a model for the solver.

use std::collections::BTreeSet;
use std::ops::Range;

use bh_fea::{Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Section};
use bh_model::{Material, Member, ModelError, Site, Structure};

use crate::SimError;
use crate::join::{Body, weld};
use crate::sweep::{ACROSS, sweep};

/// m/s²
pub(crate) const GRAVITY: f64 = 9.81;

/// Limits memory where many members lie on top of each other, to a few hundred MB.
const MAX_TIES: usize = 60_000;

/// Where one member is in the solver's model.
pub(crate) struct Part {
    pub material: Material,
    pub nodes: Range<usize>,
    pub elements: Range<usize>,
}

/// What the parts of a model are. The model itself goes to a solver.
pub(crate) struct Parts {
    /// Members in their order in the structure, then anchors. The model has one section for each,
    /// in the same order.
    all: Vec<Part>,
    member_count: usize,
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
    let mut model = Model::default();
    let mut bodies: Vec<Body> = Vec::new();
    let mut parts: Vec<Part> = Vec::new();
    for (index, shape) in shapes.enumerate() {
        let body = mesh_body(shape, &mut model, width)
            .map_err(|reason| blame(index, member_count, reason))?;
        for other in &bodies {
            model.ties.extend(weld(other, &body, width));
            if model.ties.len() > MAX_TIES {
                return Err(SimError::TooMuchOverlap);
            }
        }
        let (nodes, elements) = (model.mesh.nodes.len(), model.mesh.elements.len());
        parts.push(Part {
            material: shape.material.properties(),
            nodes: nodes - body.mesh.nodes.len()..nodes,
            elements: elements - body.mesh.elements.len()..elements,
        });
        bodies.push(body);
    }
    for anchor in &parts[member_count..] {
        model.supports.extend(hold_right_edge(&model.mesh, anchor));
    }
    let parts = Parts {
        all: parts,
        member_count,
    };
    Ok((model, parts))
}

impl Parts {
    pub fn all(&self) -> &[Part] {
        &self.all
    }

    pub fn members(&self) -> &[Part] {
        &self.all[..self.member_count]
    }

    /// The weight of everything, `share` of it. The model must be the one built with these parts,
    /// though it may have broken since.
    pub fn weight(&self, model: &Model, share: f64) -> Loads {
        let mut weight = Loads::new(model);
        weight
            .body(model, |e| {
                let density = self.all[model.mesh.elements[e].section].material.density;
                [0.0, -density * GRAVITY * share]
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

/// Meshes a member or anchor and adds it to the model, not yet joined to anything.
fn mesh_body(shape: &Member, model: &mut Model, width: f64) -> Result<Body, ModelError> {
    let material = shape.material.properties();
    let mesh = sweep(shape, model.sections.len())?;
    model.sections.push(Section {
        material: IsotropicElastic::new(material.youngs_modulus, material.poisson_ratio)
            .expect("every material has usable constants"),
        thickness: width,
    });
    let (_, first_element) = model.mesh.append(&mesh);
    Ok(Body {
        mesh,
        first_element,
        youngs_modulus: material.youngs_modulus,
    })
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

fn blame(index: usize, member_count: usize, reason: ModelError) -> SimError {
    match index.checked_sub(member_count) {
        None => SimError::Shape {
            member: index,
            reason,
        },
        Some(anchor) => SimError::Anchor { anchor },
    }
}
