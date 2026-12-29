use std::collections::BTreeSet;
use std::ops::Range;

use bh_fea::{Axis, FeaError, IsotropicElastic, Loads, Mesh, Model, Section, Solver, Vec2};
use bh_model::{Material, Member, ModelError, Site, Structure, TestLoad};

use crate::SimError;
use crate::join::{Body, close, fuse, weld};
use crate::loads::Surface;
use crate::results::{AnalysisMesh, AnalysisResult, read_mesh, read_result};
use crate::sweep::{ACROSS, Swept, sweep};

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

/// What a structure does under its own weight and test loads.
#[derive(Debug, Clone, PartialEq)]
pub struct Loaded {
    pub result: AnalysisResult,
    /// One for each load, or `None` if there is nothing under it. Such a load is left out.
    pub standing: Vec<Option<Standing>>,
}

/// Where a load stands on the structure or the ground.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Standing {
    /// On the structure as built.
    pub position: Vec2,
    /// How far the surface there moves, in metres.
    pub displacement: Vec2,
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
            let (body, laps) = mesh_body(shape, &mut model, width)
                .map_err(|reason| blame(index, member_count, reason))?;
            // An anchor is held along one edge, which must be in one piece.
            if let (true, Some(anchor)) = (laps, index.checked_sub(member_count)) {
                return Err(SimError::Anchor { anchor });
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

    /// What the structure does under its own weight and these loads.
    pub fn under(&self, loads: &[TestLoad]) -> Result<Loaded, SimError> {
        let model = self.solver.model();
        let surface = Surface::of(&model.mesh);
        let footings: Vec<_> = loads.iter().map(|load| surface.under(load)).collect();
        let mut total = self.self_weight.clone();
        for (load, footing) in loads.iter().zip(&footings) {
            let Some(footing) = footing else { continue };
            let share = load.mass * GRAVITY / footing.spread.len() as f64;
            for &at in &footing.spread {
                (total.point(model, at, [0.0, -share])).map_err(|_| SimError::OutOfRange)?;
            }
        }
        let solution = self.solver.solve(&total);
        let standing = (footings.into_iter())
            .map(|footing| {
                let at = footing?.middle;
                Some(Standing {
                    position: model.mesh.position(at.element, at.local),
                    displacement: self.solver.displacement_at(&solution, at),
                })
            })
            .collect();
        Ok(Loaded {
            result: read_result(&self.solver, &solution, &self.members),
            standing,
        })
    }
}

/// Meshes a member or anchor and adds it to the model, not yet joined to any other. Also tells
/// whether it lies over itself.
fn mesh_body(shape: &Member, model: &mut Model, width: f64) -> Result<(Body, bool), ModelError> {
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
    let mut shares: Vec<f64> = Vec::new();
    for (element, share) in body.mesh.elements.iter_mut().zip(&body.shares) {
        let section = shares.iter().position(|s| s == share).unwrap_or_else(|| {
            shares.push(*share);
            shares.len() - 1
        });
        element.section = first_section + section;
    }
    let elastic = IsotropicElastic::new(material.youngs_modulus, material.poisson_ratio)
        .expect("every material has usable constants");
    model.sections.extend(shares.iter().map(|share| Section {
        material: elastic,
        thickness: width * share,
    }));
    model.mesh.append(&body.mesh);
    Ok((body, laps))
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

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, MaterialId, Point, Station};

    use super::*;

    #[test]
    fn material_a_member_shares_with_itself_weighs_once() {
        let shape = |curve, height: f64, points: &[(f64, f64)]| Member {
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
            let (_, laps) = mesh_body(&member, &mut model, 2.0).unwrap();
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
