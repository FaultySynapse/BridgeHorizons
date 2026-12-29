//! Turns the solver's mesh and answers into triangles and values to draw.

use std::ops::Range;

use bh_fea::{Mesh, Solution, Solver, Stress, Vec2};
use bh_model::Material;

use crate::build::Part;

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

/// One value per node of the [`AnalysisMesh`].
#[derive(Debug, Clone, PartialEq)]
pub struct AnalysisResult {
    /// Share of what the material can take: 1 is its limit in tension and -1 its limit in
    /// compression. Where both act, the one closer to its limit. A material that gives way before
    /// it breaks goes past 1 while it stretches.
    pub stress: Vec<f64>,
    /// Metres.
    pub displacements: Vec<Vec2>,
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

pub(crate) fn read_result(
    solver: &Solver,
    solution: &Solution,
    members: &[Part],
) -> AnalysisResult {
    let count = node_count(members);
    let mut stress = Vec::with_capacity(count);
    for member in members {
        let averages = average_stresses(solver, solution, member);
        stress.extend(averages.iter().map(|s| share_of_limit(s, &member.material)));
    }
    AnalysisResult {
        stress,
        displacements: solution.displacements[..count].to_vec(),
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

/// How close a point is to its limit, and whether it is more pulled (positive) or pushed.
///
/// A material that snaps is judged by its strongest pull and push in any direction, each against
/// its own limit. One that gives way first is judged by the von Mises stress, which decides when
/// it does, against its strength in tension.
pub(crate) fn share_of_limit(stress: &Stress, material: &Material) -> f64 {
    let middle = (stress.xx + stress.yy) / 2.0;
    let radius = ((stress.xx - stress.yy) / 2.0).hypot(stress.xy);
    if material.ductility > 0.0 {
        let share = stress.von_mises() / material.tensile_strength;
        return if middle >= 0.0 { share } else { -share };
    }
    let tension = (middle + radius).max(0.0) / material.tensile_strength;
    let compression = (radius - middle).max(0.0) / material.compressive_strength;
    if tension >= compression {
        tension
    } else {
        -compression
    }
}

#[cfg(test)]
mod tests {
    use bh_model::MaterialId;

    use super::*;

    #[test]
    fn share_of_limit_takes_the_direction_closest_to_failing() {
        let concrete = MaterialId::Concrete.properties();
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &concrete);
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
        let share = |xx, yy, xy| share_of_limit(&Stress { xx, yy, xy }, &steel);
        assert_eq!(share(0.0, 0.0, 0.0), 0.0);
        assert_eq!(share(125e6, 0.0, 0.0), 0.5);
        assert_eq!(share(0.0, -125e6, 0.0), -0.5);
        assert_eq!(share(-250e6, -250e6, 0.0), -1.0);
        // Steel takes only 1/√3 as much in shear.
        assert!((share(0.0, 0.0, 250e6 / 3f64.sqrt()) - 1.0).abs() < 1e-12);
    }
}
