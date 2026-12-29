use std::collections::BTreeSet;
use std::ops::Range;

use bh_fea::{Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Section, Solver};
use bh_model::{Material, Member, ModelError, Site, Strip, Structure};

use crate::SimError;
use crate::join::{Body, weld};
use crate::results::{AnalysisMesh, AnalysisResult, read_mesh, read_result};
use crate::sweep::{ACROSS, sweep};

/// m/s²
const GRAVITY: f64 = 9.81;

/// Limits memory where many members lie on top of each other, to a few hundred MB.
const MAX_TIES: usize = 60_000;

/// A structure on its site, ready to be asked what loads do to it.
///
/// Building one does most of the work. Each load after that is cheap.
pub struct Analysis {
    solver: Solver,
    self_weight: Loads,
    /// Members in their order in the structure. Anchors come after them in the solver's model.
    members: Vec<Part>,
}

/// Where one member is in the solver's model.
pub(crate) struct Part {
    pub material: Material,
    pub nodes: Range<usize>,
    pub elements: Range<usize>,
}

impl Analysis {
    /// `width` is the out-of-plane size of the structure in metres.
    pub fn new(structure: &Structure, site: &Site, width: f64) -> Result<Self, SimError> {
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
            if shape.strips().is_ok_and(|strips| Strip::any_lap(&strips)) {
                return Err(match index.checked_sub(member_count) {
                    None => SimError::LapsItself { member: index },
                    Some(anchor) => SimError::Anchor { anchor },
                });
            }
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

        let solver = Solver::new(model).map_err(|error| explain(error, &parts, member_count))?;
        let mut self_weight = Loads::new(solver.model());
        let density: Vec<f64> = (parts.iter())
            .flat_map(|p| p.elements.clone().map(|_| p.material.density))
            .collect();
        self_weight
            .body(solver.model(), |e| [0.0, -density[e] * GRAVITY])
            .expect("densities are finite and the loads belong to this model");
        parts.truncate(member_count);
        Ok(Self {
            solver,
            self_weight,
            members: parts,
        })
    }

    /// The members as triangles, for drawing. Anchors are left out.
    pub fn mesh(&self) -> AnalysisMesh {
        read_mesh(&self.solver.model().mesh, &self.members)
    }

    /// What the structure does under nothing but its own weight.
    pub fn under_own_weight(&self) -> AnalysisResult {
        let solution = self.solver.solve(&self.self_weight);
        read_result(&self.solver, &solution, &self.members)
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

/// Says which member the solver's complaint is about.
fn explain(error: FeaError, parts: &[Part], member_count: usize) -> SimError {
    let (index, on_member): (_, fn(usize) -> SimError) = match error {
        FeaError::InvertedElement { element } => (
            parts.iter().position(|p| p.elements.contains(&element)),
            |member| SimError::Unmeshable { member },
        ),
        FeaError::Unstable { node } => (
            parts.iter().position(|p| p.nodes.contains(&node)),
            |member| SimError::NotHeld { member },
        ),
        FeaError::TooFlexible { node } => (
            parts.iter().position(|p| p.nodes.contains(&node)),
            |member| SimError::TooSlender { member },
        ),
        FeaError::InvalidNumber => return SimError::OutOfRange,
        FeaError::MissingReference | FeaError::UnusedNode { .. } => {
            unreachable!("the model is built from valid shapes: {error}")
        }
    };
    let index = index.expect("every node and element belongs to a part");
    match index.checked_sub(member_count) {
        None => on_member(index),
        Some(anchor) => SimError::Anchor { anchor },
    }
}
