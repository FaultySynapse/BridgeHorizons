//! The forces that act on the members from outside: their weight, and what the ground does.

use std::collections::BTreeMap;

use bh_fea::{MaterialPoint, Model, Push, Spot, Vec2};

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
/// anchors. It acts in the middle of where the two are joined, or of what pushes or holds along an edge.
/// A joint that cannot turn also twists the member, which is left out.
///
/// `pushes` are those of the model's contacts at these displacements.
pub(crate) fn from_ground(
    model: &Model,
    parts: &Parts,
    displacements: &[Vec2],
    pushes: &[Push],
) -> Vec<OutsideForce> {
    let member_count = parts.members().len();
    // Parts are in the order of their elements.
    let part_of = |element: usize| (parts.all()).partition_point(|p| p.elements.end <= element);
    // By member, anchor, and whether it is along an edge.
    let mut sums: BTreeMap<(usize, usize, bool), (OutsideForce, f64)> = BTreeMap::new();
    let mut add = |[on_member, on_ground]: [MaterialPoint; 2], share: f64, on_edge, force: Vec2| {
        let (a, b) = (part_of(on_member.element), part_of(on_ground.element));
        if a >= member_count || b < member_count {
            return;
        }
        let shift = model.mesh.value_at(displacements, on_member);
        let place = model.mesh.position(on_member.element, on_member.local);
        let (sum, shares) = sums.entry((a, b, on_edge)).or_default();
        *shares += share;
        for c in [0, 1] {
            sum.at[c] += share * place[c];
            sum.shift[c] += share * shift[c];
            sum.newtons[c] += force[c];
        }
    };
    let bolts = (model.bonds.iter())
        .flat_map(|bond| &bond.spots)
        .filter(|spot| spot.facing.is_none())
        .map(|spot| &spot.tie);
    for tie in model.ties.iter().chain(bolts) {
        let [a, b] = [tie.a, tie.b].map(|at| model.mesh.value_at(displacements, at));
        // Stiffer ties stand for more of the joint.
        let share = tie.stiffness.xx + tie.stiffness.yy;
        let force = tie.pull(a, b);
        // Either can be the member.
        add([tie.a, tie.b], share, false, force);
        add([tie.b, tie.a], share, false, force.map(|f| -f));
    }
    // Glue holds along the same edge that pushes.
    let glued = (model.bonds.iter())
        .flat_map(|bond| &bond.spots)
        .filter(|spot| spot.facing.is_some())
        .map(|Spot { tie, .. }| {
            let [a, b] = [tie.a, tie.b].map(|at| model.mesh.value_at(displacements, at));
            Push {
                at: [tie.a, tie.b],
                force: tie.pull(a, b),
            }
        });
    for Push { at: [a, b], force } in pushes.iter().copied().chain(glued) {
        // One that has just begun to hold still has its place.
        let share = force[0].hypot(force[1]).max(1e-6);
        add([a, b], share, true, force);
        add([b, a], share, true, force.map(|f| -f));
    }
    // An edge where nothing presses or holds just now is listed too, so that there are always as many.
    for contact in &model.contacts {
        let ([point, ..], [(line, _), ..]) = (&contact.points[..], &contact.line[..]) else {
            continue;
        };
        for (on_member, other) in [
            (*point, *line),
            (
                MaterialPoint {
                    element: *line,
                    local: [0.0; 2],
                },
                point.element,
            ),
        ] {
            let (a, b) = (part_of(on_member.element), part_of(other));
            if a < member_count && b >= member_count {
                sums.entry((a, b, true)).or_insert_with(|| {
                    let at = model.mesh.position(on_member.element, on_member.local);
                    let shift = model.mesh.value_at(displacements, on_member);
                    let nothing = OutsideForce {
                        at,
                        shift,
                        newtons: [0.0; 2],
                    };
                    (nothing, 1.0)
                });
            }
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
