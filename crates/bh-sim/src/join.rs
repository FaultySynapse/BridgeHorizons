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
        let before = ties.len();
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
        if ties.len() > before {
            continue;
        }
        // The probes can miss an overlap that only just reaches into the element.
        for &e in &near {
            if let Some((local, other, share)) = sliver(&fine.mesh, element, &coarse.mesh, e) {
                ties.push(Tie {
                    a: MaterialPoint {
                        element: fine.first_element + element,
                        local,
                    },
                    b: MaterialPoint {
                        element: coarse.first_element + e,
                        local: other,
                    },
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

/// The middle of what two elements share, in the local coordinates of each, and its share of the
/// first. Treats their sides as straight.
fn sliver(mesh: &Mesh, element: usize, other: &Mesh, near: usize) -> Option<(Vec2, Vec2, f64)> {
    /// A smaller share than this is rounding between edges that only touch.
    const TOUCHING: f64 = 1e-6;
    let whole = corners(mesh, element);
    let shared = clip(&whole, &corners(other, near));
    let share = area(&shared) / area(&whole);
    if share.is_nan() || share < TOUCHING {
        return None;
    }
    let count = shared.len() as f64;
    let middle = [0, 1].map(|c| shared.iter().map(|p| p[c]).sum::<f64>() / count);
    Some((
        mesh.locate(element, middle)?,
        other.locate(near, middle)?,
        share,
    ))
}

/// The part of a polygon inside a convex, anticlockwise one.
fn clip(polygon: &[Vec2], inside: &[Vec2; 4]) -> Vec<Vec2> {
    let mut kept = polygon.to_vec();
    for i in 0..4 {
        let (a, b) = (inside[i], inside[(i + 1) % 4]);
        let height = |p: Vec2| (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        let corners = std::mem::take(&mut kept);
        for (j, &p) in corners.iter().enumerate() {
            let q = corners[(j + 1) % corners.len()];
            let (hp, hq) = (height(p), height(q));
            if hp >= 0.0 {
                kept.push(p);
            }
            if (hp >= 0.0) != (hq >= 0.0) {
                let share = hp / (hp - hq);
                kept.push([0, 1].map(|c| p[c] + (q[c] - p[c]) * share));
            }
        }
    }
    kept
}

fn corners(mesh: &Mesh, element: usize) -> [Vec2; 4] {
    let nodes = mesh.elements[element].nodes;
    [0, 1, 2, 3].map(|i| mesh.nodes[nodes[i]])
}

fn area(polygon: &[Vec2]) -> f64 {
    let next = polygon.iter().cycle().skip(1);
    let twice: f64 = (polygon.iter().zip(next))
        .map(|(p, q)| p[0] * q[1] - p[1] * q[0])
        .sum();
    twice / 2.0
}

/// Average area of an element.
fn element_size(mesh: &Mesh) -> f64 {
    let count = mesh.elements.len();
    (0..count).map(|e| area(&corners(mesh, e))).sum::<f64>() / count as f64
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Square elements half a metre wide, 1 m high.
    fn bar(from: Vec2, length: usize, youngs_modulus: f64) -> Body {
        let shape = |s: f64, t: f64| [from[0] + s * length as f64, from[1] + t];
        Body {
            mesh: Mesh::mapped(2 * length, 2, 0, shape),
            first_element: 0,
            youngs_modulus,
        }
    }

    fn total(ties: &[Tie]) -> f64 {
        ties.iter().map(|t| t.stiffness.xx).sum()
    }

    #[test]
    fn stiffness_follows_the_shared_area_width_and_softer_material() {
        let (soft, stiff) = (10e9, 200e9);
        let beam = bar([0.0, 0.0], 4, soft);
        // Per element of a quarter square metre.
        let per_area = 1000.0 * soft / 4.0 / 0.25;
        // From half of the beam's height down to 1% of it.
        for depth in [0.5, 0.25, 0.01] {
            let post = bar([1.0, 1.0 - depth], 2, stiff);
            for ties in [weld(&beam, &post, 3.0), weld(&post, &beam, 3.0)] {
                let expected = per_area * 2.0 * depth * 3.0;
                assert!((total(&ties) / expected - 1.0).abs() < 1e-6, "{depth}");
            }
        }
    }

    #[test]
    fn touching_edges_are_not_joined() {
        let beam = bar([0.0, 0.0], 4, 1e9);
        for from in [[1.0, 1.0], [4.0, 0.0], [4.0, 1.0], [0.1 + 0.2 + 3.7, 0.0]] {
            assert!(weld(&beam, &bar(from, 2, 1e9), 1.0).is_empty());
        }
    }
}
