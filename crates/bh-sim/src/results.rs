//! Turns the solver's mesh and answers into triangles and values to draw.

use std::ops::Range;

use bh_fea::{Loads, Mesh, Solution, Solver, Stress, Vec2};
use bh_model::Material;

use crate::build::{Part, Parts};
use crate::forces::{OutsideForce, Pieces, from_ground};

/// The analysed members as triangles. Members do not share nodes, so that results stay sharp
/// where they overlap.
#[derive(Debug, Clone, PartialEq)]
pub struct AnalysisMesh {
    pub nodes: Vec<Vec2>,
    /// Anticlockwise.
    pub triangles: Vec<[usize; 3]>,
    /// The nodes of each member, in the order of the structure. Copies made when something
    /// breaks are not among them: they come after all of these.
    pub members: Vec<Range<usize>>,
}

/// Stress and movement have one value per node of the [`AnalysisMesh`].
#[derive(Debug, Clone, PartialEq)]
pub struct AnalysisResult {
    /// A material that gives way before it breaks goes past 1 while it stretches.
    pub stress: Vec<Share>,
    /// Metres.
    pub displacements: Vec<Vec2>,
    /// The weight of each piece of a member, at its centre of mass. The number of these depends
    /// only on the mesh.
    pub weights: Vec<OutsideForce>,
    /// What the ground does to each member joined to it. The number of these never changes.
    pub ground: Vec<OutsideForce>,
}

/// How much of what a material can take is used at a point, where 1 is the limit.
///
/// Both are kept because in shear they are about equal. A single number would jump from one sign
/// to the other between neighbours, and a picture blended from it would show no stress there.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Share {
    /// Never negative.
    pub tension: f64,
    /// Never negative.
    pub compression: f64,
}

impl Share {
    /// The one closer to its limit, with compression negative.
    pub fn signed(self) -> f64 {
        if self.tension >= self.compression {
            self.tension
        } else {
            -self.compression
        }
    }

    /// The one closer to its limit. Never negative.
    pub fn worst(self) -> f64 {
        self.tension.max(self.compression)
    }
}

/// An element's corners cut off at its midsides, then the square that is left.
pub(crate) const TRIANGLES: [[usize; 3]; 6] = [
    [0, 4, 7],
    [1, 5, 4],
    [2, 6, 5],
    [3, 7, 6],
    [4, 5, 6],
    [4, 6, 7],
];

// Members come first in the solver's model, so their nodes and elements keep their numbers.

pub(crate) fn read_mesh(mesh: &Mesh, members: &[Part]) -> AnalysisMesh {
    let elements = members.last().map_or(0, |m| m.elements.end);
    AnalysisMesh {
        nodes: mesh.nodes[..node_count(members)].to_vec(),
        triangles: mesh.elements[..elements]
            .iter()
            .flat_map(|e| TRIANGLES.map(|t| t.map(|i| e.nodes[i])))
            .collect(),
        members: members.iter().map(|m| m.nodes.clone()).collect(),
    }
}

/// `pieces` are those of the mesh, and `weight` is what the members weigh.
pub(crate) fn read_result(
    solver: &Solver,
    solution: &Solution,
    parts: &Parts,
    pieces: &Pieces,
    weight: &Loads,
) -> AnalysisResult {
    let members = parts.members();
    let model = solver.model();
    let count = node_count(members);
    let mut stress = Vec::with_capacity(count);
    for member in members {
        let averages = average_stresses(solver, solution, member);
        stress.extend(averages.iter().map(|s| share_of_limit(s, &member.material)));
    }
    AnalysisResult {
        stress,
        displacements: solution.displacements[..count].to_vec(),
        weights: pieces.weights(
            &model.mesh.nodes[..count],
            &solution.displacements[..count],
            &weight.at_nodes()[..count],
        ),
        ground: from_ground(model, parts, &solution.displacements),
    }
}

pub(crate) fn node_count(members: &[Part]) -> usize {
    members.last().map_or(0, |m| m.nodes.end)
}

/// Stress at each of a member's nodes, averaged over the elements that meet there.
fn average_stresses(solver: &Solver, solution: &Solution, member: &Part) -> Vec<Stress> {
    let zero = Stress {
        xx: 0.0,
        yy: 0.0,
        xy: 0.0,
    };
    let mut sums = vec![(zero, 0.0); member.nodes.len()];
    for element in member.elements.clone() {
        let nodes = solver.model().mesh.elements[element].nodes;
        for (node, s) in nodes.iter().zip(solver.nodal_stresses(solution, element)) {
            let (sum, count) = &mut sums[node - member.nodes.start];
            sum.xx += s.xx;
            sum.yy += s.yy;
            sum.xy += s.xy;
            *count += 1.0;
        }
    }
    sums.into_iter()
        .map(|(sum, count)| Stress {
            xx: sum.xx / count,
            yy: sum.yy / count,
            xy: sum.xy / count,
        })
        .collect()
}

/// How close a point is to its limits.
///
/// A material that snaps is judged by its strongest pull and push in any direction, each against
/// its own limit. One that gives way first is judged by the von Mises stress, which decides when
/// it does, against its strength in tension. The stronger of pull and push gets that share, and
/// the other is in proportion.
pub(crate) fn share_of_limit(stress: &Stress, material: &Material) -> Share {
    let middle = (stress.xx + stress.yy) / 2.0;
    let radius = ((stress.xx - stress.yy) / 2.0).hypot(stress.xy);
    let (pull, push) = ((middle + radius).max(0.0), (radius - middle).max(0.0));
    if material.ductility > 0.0 {
        let strongest = pull.max(push);
        if strongest == 0.0 {
            return Share::default();
        }
        let share = stress.von_mises() / material.tensile_strength;
        return Share {
            tension: share * (pull / strongest),
            compression: share * (push / strongest),
        };
    }
    Share {
        tension: pull / material.tensile_strength,
        compression: push / material.compressive_strength,
    }
}

#[cfg(test)]
mod tests {
    use bh_model::MaterialId;

    use super::*;

    #[test]
    fn share_of_limit_takes_the_direction_closest_to_failing() {
        let concrete = MaterialId::Concrete.properties();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &concrete).signed();
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        assert_eq!(share(1.5e6, 0.0, 0.0), 0.5);
        assert_eq!(share(0.0, -15e6, 0.0), -0.5);
        assert_eq!(share(-15e6, -3e6, 0.0), -0.5);
        // Pushed ten times harder than pulled, which this material takes equally well.
        assert_eq!(share(1.2e6, -15e6, 0.0), -0.5);
        assert_eq!(share(1.8e6, -15e6, 0.0), 0.6);
        // Pure shear pulls as hard as it pushes.
        assert!((share(0.0, 0.0, 1.5e6) - 0.5).abs() < 1e-12);
    }

    #[test]
    fn share_of_limit_says_when_steel_gives_way() {
        let steel = MaterialId::Steel.properties();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &steel).signed();
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        assert_eq!(share(125e6, 0.0, 0.0), 0.5);
        assert_eq!(share(0.0, -125e6, 0.0), -0.5);
        assert_eq!(share(-250e6, -250e6, 0.0), -1.0);
        // Steel takes only 1/√3 as much in shear.
        assert!((share(0.0, 0.0, 250e6 / 3f64.sqrt()) - 1.0).abs() < 1e-12);
    }

    #[test]
    fn shear_is_near_both_limits() {
        let shear = Stress {
            xx: 0.0,
            yy: 0.0,
            xy: 1.5e6,
        };
        let concrete = share_of_limit(&shear, &MaterialId::Concrete.properties());
        assert!((concrete.tension - 0.5).abs() < 1e-12);
        // It takes ten times as much compression.
        assert!((concrete.compression - 0.05).abs() < 1e-12);
        let steel = share_of_limit(&shear, &MaterialId::Steel.properties());
        assert!(steel.worst() > 0.0);
        assert!((steel.tension - steel.compression).abs() < 1e-12);
    }

    #[test]
    fn stress_in_one_direction_leaves_the_other_share_at_zero() {
        for material in [MaterialId::Steel, MaterialId::Timber] {
            let properties = material.properties();
            let along = |xx| Stress {
                xx,
                yy: 0.0,
                xy: 0.0,
            };
            let half = 0.5 * properties.tensile_strength;
            let (pulled, pushed) = (
                share_of_limit(&along(half), &properties),
                share_of_limit(&along(-half), &properties),
            );
            assert_eq!((pulled.tension, pulled.compression), (0.5, 0.0));
            assert_eq!((pushed.tension, pushed.compression), (0.0, 0.5));
        }
    }
}
