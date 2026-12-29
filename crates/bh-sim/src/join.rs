//! Ties meshes together where they overlap.

use bh_fea::{MaterialPoint, Mesh, Stiffness, Tie, Vec2};

use crate::sweep::ACROSS;

/// Ties per element, along each side. Many more would lock the elements.
const TIES: usize = 3;
/// Points along each side of a tie's share of the element that test how much of it overlaps.
const PROBES: usize = 2;
/// Stiffness per area is this many times Young's modulus over the depth squared.
/// `docs/tech/analysis.md` gives the reasons for this and for [`TIES`].
const TIE_STIFFNESS: f64 = 1000.0;

/// One member's or anchor's share of the whole mesh.
pub(crate) struct Body {
    pub mesh: Mesh,
    /// Its first element in the whole mesh.
    pub first_element: usize,
    pub youngs_modulus: f64,
}

/// Holds two bodies together over the area they share. Touching edges share none.
///
/// PLACEHOLDER: every overlap is joined all over, as if welded or cast together (#14).
pub(crate) fn weld(a: &Body, b: &Body, thickness: f64) -> Vec<Tie> {
    let (all_a, all_b) = (Bounds::of(&a.mesh.nodes), Bounds::of(&b.mesh.nodes));
    if !all_a.meets(&all_b) {
        return Vec::new();
    }
    // The finer mesh places the ties, so that none of its elements in the overlap goes without.
    let (fine, coarse, shared) = if element_size(&a.mesh) <= element_size(&b.mesh) {
        (a, b, all_b)
    } else {
        (b, a, all_a)
    };
    let coarse_bounds: Vec<Bounds> = (0..coarse.mesh.elements.len())
        .map(|e| Bounds::of_element(&coarse.mesh, e))
        .collect();
    let softer = fine.youngs_modulus.min(coarse.youngs_modulus);
    // An element is the depth over `ACROSS` in size, so its size drops out.
    let per_element = TIE_STIFFNESS * softer * thickness / (ACROSS * ACROSS) as f64;

    let mut ties = Vec::new();
    for element in 0..fine.mesh.elements.len() {
        let bounds = Bounds::of_element(&fine.mesh, element);
        if !bounds.meets(&shared) {
            continue;
        }
        let near: Vec<usize> = (0..coarse_bounds.len())
            .filter(|&e| coarse_bounds[e].meets(&bounds))
            .collect();
        if near.is_empty() {
            continue;
        }
        let find = |local: Vec2| {
            let position = fine.mesh.position(element, local);
            near.iter().find_map(|&e| {
                coarse.mesh.locate(e, position).map(|local| MaterialPoint {
                    element: coarse.first_element + e,
                    local,
                })
            })
        };
        for part in 0..TIES * TIES {
            if let Some((local, other, share)) = middle_of_overlap(part, find) {
                ties.push(Tie {
                    a: MaterialPoint {
                        element: fine.first_element + element,
                        local,
                    },
                    b: other,
                    stiffness: Stiffness::uniform(per_element * share),
                });
            }
        }
    }
    ties
}

/// The middle of what overlaps in one part of an element, the point there in the other mesh,
/// and the share of the whole element it stands for.
fn middle_of_overlap(
    part: usize,
    find: impl Fn(Vec2) -> Option<MaterialPoint>,
) -> Option<(Vec2, MaterialPoint, f64)> {
    let (column, row) = (part / TIES, part % TIES);
    let probe = |cell: usize, i: usize| {
        2.0 * ((cell * PROBES + i) as f64 + 0.5) / (TIES * PROBES) as f64 - 1.0
    };
    let inside: Vec<(Vec2, MaterialPoint)> = (0..PROBES * PROBES)
        .map(|i| [probe(column, i / PROBES), probe(row, i % PROBES)])
        .filter_map(|local| find(local).map(|other| (local, other)))
        .collect();
    let &(first, other) = inside.first()?;
    let count = inside.len() as f64;
    let middle = [0, 1].map(|c| inside.iter().map(|(local, _)| local[c]).sum::<f64>() / count);
    // The middle can fall outside where the other edge is hollow.
    let (local, other) = find(middle).map_or((first, other), |other| (middle, other));
    let share = count / (TIES * TIES * PROBES * PROBES) as f64;
    Some((local, other, share))
}

/// Average area of an element.
fn element_size(mesh: &Mesh) -> f64 {
    let twice_area = |corners: [Vec2; 4]| -> f64 {
        (0..4)
            .map(|i| (corners[i], corners[(i + 1) % 4]))
            .map(|(p, q)| p[0] * q[1] - p[1] * q[0])
            .sum()
    };
    let corners = |nodes: [usize; 8]| [0, 1, 2, 3].map(|i| mesh.nodes[nodes[i]]);
    let total: f64 = mesh
        .elements
        .iter()
        .map(|e| twice_area(corners(e.nodes)))
        .sum();
    total / 2.0 / mesh.elements.len() as f64
}

/// The smallest upright box around some points.
#[derive(Clone, Copy)]
struct Bounds {
    min: Vec2,
    max: Vec2,
}

impl Bounds {
    fn of<'a>(points: impl IntoIterator<Item = &'a Vec2>) -> Self {
        let empty = Self {
            min: [f64::INFINITY; 2],
            max: [f64::NEG_INFINITY; 2],
        };
        points.into_iter().fold(empty, |b, p| Self {
            min: [b.min[0].min(p[0]), b.min[1].min(p[1])],
            max: [b.max[0].max(p[0]), b.max[1].max(p[1])],
        })
    }

    fn of_element(mesh: &Mesh, element: usize) -> Self {
        Self::of(mesh.elements[element].nodes.iter().map(|&n| &mesh.nodes[n]))
    }

    fn meets(&self, other: &Self) -> bool {
        (0..2).all(|c| self.min[c] <= other.max[c] && other.min[c] <= self.max[c])
    }
}
