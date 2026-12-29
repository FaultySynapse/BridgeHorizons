//! The forces that act on the members from outside: their weight, and what the ground does.

use std::collections::BTreeMap;

use bh_fea::{Model, Vec2};

use crate::build::Parts;
use crate::results::AnalysisMesh;

/// A force on the structure, for its whole width.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct OutsideForce {
    /// Where it acts, on the structure as built.
    pub at: Vec2,
    /// How far that place has moved, in metres.
    pub shift: Vec2,
    pub newtons: Vec2,
}

/// The pieces that an [`AnalysisMesh`] is in. A member that has not broken is one piece.
#[derive(Default)]
pub(crate) struct Pieces {
    /// The piece of each node.
    of_nodes: Vec<usize>,
    count: usize,
}

impl Pieces {
    /// Numbered in the order of their first nodes.
    pub fn of(mesh: &AnalysisMesh) -> Self {
        let mut parents: Vec<usize> = (0..mesh.nodes.len()).collect();
        for &[a, b, c] in &mesh.triangles {
            for other in [b, c] {
                let (a, b) = (root(&mut parents, a), root(&mut parents, other));
                parents[a.max(b)] = a.min(b);
            }
        }
        let mut count = 0;
        let mut of_nodes = vec![0; parents.len()];
        for node in 0..parents.len() {
            let first = root(&mut parents, node);
            of_nodes[node] = if first == node {
                count += 1;
                count - 1
            } else {
                of_nodes[first]
            };
        }
        Self { of_nodes, count }
    }

    /// The weight of each piece, at its centre of mass. All arrays have one entry for each node of
    /// the mesh, and `weight` is in newtons.
    pub fn weights(
        &self,
        nodes: &[Vec2],
        displacements: &[Vec2],
        weight: &[Vec2],
    ) -> Vec<OutsideForce> {
        let mut sums = vec![OutsideForce::default(); self.count];
        for (node, &piece) in self.of_nodes.iter().enumerate() {
            let sum = &mut sums[piece];
            for c in [0, 1] {
                // Node shares place the centre of mass exactly, though some are negative.
                sum.at[c] += weight[node][1] * nodes[node][c];
                sum.shift[c] += weight[node][1] * displacements[node][c];
                sum.newtons[c] += weight[node][c];
            }
        }
        for sum in &mut sums {
            sum.at = sum.at.map(|v| v / sum.newtons[1]);
            sum.shift = sum.shift.map(|v| v / sum.newtons[1]);
        }
        sums
    }
}

fn root(parents: &mut [usize], mut node: usize) -> usize {
    while parents[node] != node {
        parents[node] = parents[parents[node]];
        node = parents[node];
    }
    node
}

/// What each anchor does to each member that is joined to it, in the order of members and then
/// anchors. It acts in the middle of where the two are joined. A joint that cannot turn also twists
/// the member, which is left out.
pub(crate) fn from_ground(
    model: &Model,
    parts: &Parts,
    displacements: &[Vec2],
) -> Vec<OutsideForce> {
    let member_count = parts.members().len();
    // Parts are in the order of their elements.
    let part_of = |element: usize| (parts.all()).partition_point(|p| p.elements.end <= element);
    let mut sums: BTreeMap<(usize, usize), (OutsideForce, f64)> = BTreeMap::new();
    for tie in &model.ties {
        let (a, b) = (part_of(tie.a.element), part_of(tie.b.element));
        // The later part is always `b`, and anchors come last.
        let (member, anchor, on_member, sign) = match (a < member_count, b < member_count) {
            (true, false) => (a, b, tie.a, 1.0),
            (false, true) => (b, a, tie.b, -1.0),
            _ => continue,
        };
        let moved = |at| model.mesh.value_at(displacements, at);
        let pull = tie.pull(moved(tie.a), moved(tie.b));
        let place = model.mesh.position(on_member.element, on_member.local);
        let shift = moved(on_member);
        // Stiffer ties stand for more of the joint.
        let share = tie.stiffness.xx + tie.stiffness.yy;
        let (sum, shares) = sums.entry((member, anchor)).or_default();
        *shares += share;
        for c in [0, 1] {
            sum.at[c] += share * place[c];
            sum.shift[c] += share * shift[c];
            sum.newtons[c] += sign * pull[c];
        }
    }
    (sums.into_values())
        .map(|(sum, shares)| OutsideForce {
            at: sum.at.map(|v| v / shares),
            shift: sum.shift.map(|v| v / shares),
            newtons: sum.newtons,
        })
        .collect()
}
