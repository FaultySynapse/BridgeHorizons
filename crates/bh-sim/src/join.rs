//! Ties meshes together where they overlap.

use bh_fea::{Bond, MaterialPoint, Mesh, Spot, Stiffness, Tie, Vec2};
use bh_model::{Joint, JointType, Material, Point};

use crate::sweep::ACROSS;

/// Ties per element, along each side. Many more would lock the elements.
const TIES: usize = 3;
/// Points along each side of a tie's share of the element that test how much of it overlaps.
const PROBES: usize = 2;
/// Stiffness per area is this many times Young's modulus over the depth squared.
/// `docs/tech/analysis.md` gives the reasons for this and for [`TIES`].
const TIE_STIFFNESS: f64 = 1000.0;

/// A mesh follows a curve more closely than the outline does. Ties up to this share of an element
/// outside a joint still belong to it.
const OFF_THE_MESH: f64 = 0.1;

/// One member's or anchor's share of the whole mesh.
pub(crate) struct Body {
    pub mesh: Mesh,
    /// Elements through its depth where it was swept.
    pub across: usize,
    /// Its first element in the whole mesh.
    pub first_element: usize,
    pub material: Material,
    /// How much of the full thickness each element has as far as the body itself goes. Less than 1
    /// where it lies over itself, so that its layers add up to one solid. It is held to others by
    /// that much, even where it makes room for them.
    pub shares: Vec<f64>,
}

/// Makes two bodies one where they are merged. `joints` are all those between the two.
pub(crate) fn merge(a: &Body, b: &Body, joints: &[&Joint], thickness: f64) -> Vec<Tie> {
    if joints.iter().all(|j| j.joint != JointType::Merged) {
        return Vec::new();
    }
    let softer = (a.material.youngs_modulus).min(b.material.youngs_modulus);
    let ties = weld(a, b, |body, element| {
        tie_stiffness(softer, thickness * body.shares[element])
    });
    in_joints(ties, a, b, joints)
        .filter(|(_, joint)| joints[*joint].joint == JointType::Merged)
        .map(|(tie, _)| tie)
        .collect()
}

/// The bolts between two bodies that both keep what they share, with which of `joints` each lot is
/// in. `joints` are all those between the two.
pub(crate) fn bolt(a: &Body, b: &Body, joints: &[&Joint], thickness: f64) -> Vec<(usize, Bond)> {
    let bolted: Vec<usize> = (0..joints.len())
        .filter(|&joint| {
            joints[joint].joint == JointType::Bolted && !joints[joint].meets_along_edge()
        })
        .collect();
    let bolts = bolted
        .first()
        .and_then(|&joint| joints[joint].bond(&a.material, &b.material));
    let Some(bolts) = bolts else {
        return Vec::new();
    };
    let ties = weld(a, b, |body, element| {
        let area = area(&corners(&body.mesh, element));
        bolts.stiffness * area * thickness * body.shares[element]
    });
    let mut spots = vec![Vec::new(); joints.len()];
    for (tie, joint) in in_joints(ties, a, b, joints) {
        spots[joint].push(Spot { tie, facing: None });
    }
    (bolted.into_iter())
        .map(|joint| {
            let spots = std::mem::take(&mut spots[joint]);
            let limit = bolts.limit();
            (joint, Bond { spots, limit })
        })
        .filter(|(_, bond)| !bond.spots.is_empty())
        .collect()
}

/// Each tie with which of the joints it is in. The two bodies may also touch elsewhere, which joins
/// nothing.
fn in_joints(
    ties: Vec<Tie>,
    a: &Body,
    b: &Body,
    joints: &[&Joint],
) -> impl Iterator<Item = (Tie, usize)> {
    let reach = OFF_THE_MESH * element_size(&a.mesh).min(element_size(&b.mesh)).sqrt();
    (ties.into_iter()).filter_map(move |tie| {
        let [x, y] = position(a, b, tie.a);
        (joints.iter().enumerate())
            .map(|(i, joint)| (joint.region.distance_to(Point { x, y }), i))
            .min_by(|i, j| i.0.total_cmp(&j.0))
            .filter(|(distance, _)| *distance <= reach)
            .map(|(_, joint)| (tie, joint))
    })
}

/// Where a point of either body is.
fn position(a: &Body, b: &Body, at: MaterialPoint) -> Vec2 {
    let body = [a, b]
        .into_iter()
        .find(|body| {
            (body.first_element..body.first_element + body.mesh.elements.len())
                .contains(&at.element)
        })
        .expect("the point is in one of the two");
    body.mesh
        .position(at.element - body.first_element, at.local)
}

/// Ties two bodies together over the area they share. Touching edges share none. `stiffness` is that
/// of the ties over a whole element of either.
fn weld(a: &Body, b: &Body, stiffness: impl Fn(&Body, usize) -> f64) -> Vec<Tie> {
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
    let coarse_bounds = element_bounds(&coarse.mesh);
    let mut ties = Vec::new();
    for (element, bounds) in element_bounds(&fine.mesh).iter().enumerate() {
        if !bounds.meets(&shared) {
            continue;
        }
        let near: Vec<usize> = (0..coarse_bounds.len())
            .filter(|&e| coarse_bounds[e].meets(bounds))
            .collect();
        let stiffness = stiffness(fine, element);
        ties.extend(tie_element(fine, element, coarse, &near, stiffness));
    }
    ties
}

/// Makes a body that lies over itself one solid: shares its thickness between the layers, and
/// holds them together.
pub(crate) fn fuse(body: &mut Body, thickness: f64) -> Vec<Tie> {
    let mesh = &body.mesh;
    let count = mesh.elements.len();
    let bounds = element_bounds(mesh);
    let sizes: Vec<f64> = (0..count).map(|e| area(&corners(mesh, e))).collect();
    // Elements that share a node lie side by side. Passing over them only saves time.
    let beside = |e: usize, f: usize| {
        let nodes = &mesh.elements[f].nodes;
        mesh.elements[e].nodes.iter().any(|n| nodes.contains(n))
    };
    let layers: Vec<Vec<usize>> = (0..count)
        .map(|e| {
            (0..count)
                .filter(|&f| bounds[e].meets(&bounds[f]) && !beside(e, f))
                .collect()
        })
        .collect();
    body.shares = (0..count)
        .map(|e| share_of_thickness(mesh, e, &layers[e]))
        .collect();

    let mut ties = Vec::new();
    for e in 0..count {
        // The smaller of two elements places the ties.
        let larger: Vec<usize> = (layers[e].iter().copied())
            .filter(|&f| (sizes[e], e) < (sizes[f], f))
            .collect();
        let stiffness = tie_stiffness(body.material.youngs_modulus, thickness * body.shares[e]);
        ties.extend(tie_element(body, e, body, &larger, stiffness));
    }
    ties
}

/// Holds the end of a swept body to its start, where one lies along the other.
pub(crate) fn close(body: &Body, thickness: f64) -> Vec<Tie> {
    /// Where the ties go along each element. More of them would lock the elements.
    const ALONG: [f64; 2] = [-0.577, 0.577];
    let across = body.across;
    let last_column = body.mesh.elements.len() - across;
    // The elements along each end, and the side of them that lies on it.
    let (start, end) = ((0, -1.0), (last_column, 1.0));
    let at = |(first, side): (usize, f64), row: usize, along: f64| {
        body.mesh.position(first + row, [side, along])
    };
    let line = |end| {
        let [a, b] = [at(end, 0, -1.0), at(end, across - 1, 1.0)];
        (a, [b[0] - a[0], b[1] - a[1]])
    };
    let dot = |a: Vec2, b: Vec2| a[0] * b[0] + a[1] * b[1];
    let squared = |end| dot(line(end).1, line(end).1);
    let (short, long) = if squared(start) <= squared(end) {
        (start, end)
    } else {
        (end, start)
    };
    let (origin, direction) = line(long);
    // Per length instead of per area, so over the depth instead of its square.
    let stiffness =
        TIE_STIFFNESS * body.material.youngs_modulus * thickness / (across * ALONG.len()) as f64;
    (0..across)
        .flat_map(|row| ALONG.map(|along| (row, along)))
        .map(|(row, along)| {
            let [x, y] = at(short, row, along);
            let share = dot([x - origin[0], y - origin[1]], direction) / squared(long);
            let rows = share.clamp(0.0, 1.0) * across as f64;
            let other = (rows as usize).min(across - 1);
            let point = |(first, side): (usize, f64), row: usize, along: f64| MaterialPoint {
                element: body.first_element + first + row,
                local: [side, along],
            };
            Tie {
                a: point(short, row, along),
                b: point(long, other, 2.0 * (rows - other as f64) - 1.0),
                stiffness: Stiffness::uniform(stiffness),
            }
        })
        .collect()
}

/// One over the number of layers, averaged over an element.
fn share_of_thickness(mesh: &Mesh, element: usize, others: &[usize]) -> f64 {
    /// Points along each side that count the layers.
    const POINTS: usize = 6;
    if others.is_empty() {
        return 1.0;
    }
    let at = |i: usize| 2.0 * (i as f64 + 0.5) / POINTS as f64 - 1.0;
    let total: f64 = (0..POINTS * POINTS)
        .map(|i| mesh.position(element, [at(i / POINTS), at(i % POINTS)]))
        .map(|p| {
            let over = (others.iter())
                .filter(|&&f| mesh.locate(f, p).is_some())
                .count();
            1.0 / (1 + over) as f64
        })
        .sum();
    total / (POINTS * POINTS) as f64
}

/// Stiffness of the ties over a whole element. An element is the depth over `ACROSS` in size, so
/// its size drops out.
fn tie_stiffness(youngs_modulus: f64, thickness: f64) -> f64 {
    TIE_STIFFNESS * youngs_modulus * thickness / (ACROSS * ACROSS) as f64
}

/// Ties an element to those of `near` that it overlaps, which belong to `other`.
fn tie_element(
    body: &Body,
    element: usize,
    other: &Body,
    near: &[usize],
    stiffness: f64,
) -> Vec<Tie> {
    let tie = |local: Vec2, (e, other_local): (usize, Vec2), share: f64| Tie {
        a: MaterialPoint {
            element: body.first_element + element,
            local,
        },
        b: MaterialPoint {
            element: other.first_element + e,
            local: other_local,
        },
        stiffness: Stiffness::uniform(stiffness * share),
    };
    let find = |local: Vec2| {
        let position = body.mesh.position(element, local);
        near.iter()
            .find_map(|&e| other.mesh.locate(e, position).map(|local| (e, local)))
    };
    let ties: Vec<Tie> = (0..TIES * TIES)
        .filter_map(|part| middle_of_overlap(part, find))
        .map(|(local, found, share)| tie(local, found, share))
        .collect();
    if !ties.is_empty() {
        return ties;
    }
    // The probes can miss an overlap that only just reaches into the element.
    near.iter()
        .filter_map(|&e| {
            let (local, other_local, share) = sliver(&body.mesh, element, &other.mesh, e)?;
            Some(tie(local, (e, other_local), share))
        })
        .collect()
}

/// The middle of what overlaps in one part of an element, the element and point there in the
/// other mesh, and the share of the whole element it stands for.
fn middle_of_overlap(
    part: usize,
    find: impl Fn(Vec2) -> Option<(usize, Vec2)>,
) -> Option<(Vec2, (usize, Vec2), f64)> {
    let (column, row) = (part / TIES, part % TIES);
    let probe = |cell: usize, i: usize| {
        2.0 * ((cell * PROBES + i) as f64 + 0.5) / (TIES * PROBES) as f64 - 1.0
    };
    let inside: Vec<(Vec2, (usize, Vec2))> = (0..PROBES * PROBES)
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

fn element_bounds(mesh: &Mesh) -> Vec<Bounds> {
    (0..mesh.elements.len())
        .map(|e| Bounds::of_element(mesh, e))
        .collect()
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
    use bh_model::{JointType, MaterialId, Outline, PartId};

    use super::*;

    /// Square elements half a metre wide, 1 m high.
    fn bar(from: Vec2, length: usize, youngs_modulus: f64) -> Body {
        let shape = |s: f64, t: f64| [from[0] + s * length as f64, from[1] + t];
        Body {
            across: ACROSS,
            mesh: Mesh::mapped(2 * length, 2, 0, shape),
            first_element: 0,
            material: Material {
                youngs_modulus,
                ..MaterialId::Steel.properties()
            },
            shares: vec![1.0; 2 * length * 2],
        }
    }

    /// Ties as stiff as those of a merged joint.
    fn weld(a: &Body, b: &Body, thickness: f64) -> Vec<Tie> {
        let softer = (a.material.youngs_modulus).min(b.material.youngs_modulus);
        super::weld(a, b, |body, element| {
            tie_stiffness(softer, thickness * body.shares[element])
        })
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

    fn joint(joint: JointType, (left, right): (f64, f64), near: Point) -> Joint {
        let corners = [(left, 0.5), (right, 0.5), (right, 1.0), (left, 1.0)];
        Joint {
            between: [PartId::Member(0), PartId::Member(1)],
            near,
            joint,
            kept: PartId::Member(0),
            edge: vec![],
            region: Outline {
                boundary: corners.map(|(x, y)| Point { x, y }).to_vec(),
                holes: vec![],
            },
            choices: vec![joint],
        }
    }

    #[test]
    fn each_place_where_two_bodies_overlap_is_joined_in_its_own_way() {
        // One beam rests in another at both of its ends.
        let below = bar([0.0, 0.0], 8, 1e9);
        let mut above = bar([0.0, 0.5], 2, 1e9);
        above.mesh.append(&bar([5.0, 0.5], 3, 1e9).mesh);
        above.first_element = below.mesh.elements.len();
        let left = joint(JointType::Merged, (0.0, 2.0), Point { x: 1.0, y: 0.75 });
        let right = joint(JointType::Separate, (5.0, 8.0), Point { x: 6.0, y: 0.75 });

        let ties = merge(&below, &above, &[&left, &right], 3.0);
        assert!((ties.iter()).all(|tie| position(&below, &above, tie.a)[0] < 2.0));
        // Half a metre deep and two metres long.
        let expected = 1000.0 * 1e9 / 4.0 / 0.25 * 3.0;
        assert!((total(&ties) / expected - 1.0).abs() < 1e-6);

        assert!(merge(&below, &above, &[], 3.0).is_empty());
        let apart = [left, right].map(|j| Joint {
            joint: JointType::Separate,
            ..j
        });
        assert!(merge(&below, &above, &[&apart[0], &apart[1]], 3.0).is_empty());
    }

    #[test]
    fn a_place_that_only_touches_is_not_held_by_a_joint_elsewhere() {
        // The left end reaches 1 cm into the other, and the right end half a metre.
        let below = bar([0.0, 0.0], 8, 1e9);
        let mut above = bar([0.0, 0.99], 2, 1e9);
        above.mesh.append(&bar([5.0, 0.5], 3, 1e9).mesh);
        above.first_element = below.mesh.elements.len();
        let right = joint(JointType::Bolted, (5.0, 8.0), Point { x: 6.0, y: 0.75 });
        let [(0, bond)] = &bolt(&below, &above, &[&right], 1.0)[..] else {
            panic!("one lot of bolts");
        };
        assert!((bond.spots.iter()).all(|s| position(&below, &above, s.tie.a)[0] > 4.9));
        // Over one and a half square metres, 1 m wide.
        let ties: Vec<Tie> = bond.spots.iter().map(|spot| spot.tie).collect();
        let strength = MaterialId::Steel.properties().compressive_strength;
        let holds = total(&ties) * bond.limit / (2.0 * strength * 1.5);
        assert!((holds - 1.0).abs() < 1e-6, "{holds}");
        assert!(merge(&below, &above, &[&right], 1.0).is_empty());
    }

    #[test]
    fn a_body_over_itself_shares_its_thickness() {
        // Two bars in one body, one over the right half of the other and half a metre higher.
        let mut body = bar([0.0, 0.0], 4, 1e9);
        body.mesh.append(&bar([2.0, 0.5], 2, 1e9).mesh);
        let ties = fuse(&mut body, 3.0);
        let mass: f64 = (body.shares.iter().enumerate())
            .map(|(e, share)| share * area(&corners(&body.mesh, e)))
            .sum();
        // Together they cover 4 + 2 square metres, less the one they share.
        assert!((mass - 5.0).abs() < 1e-9, "{mass}");
        let expected = 1000.0 * 1e9 / 4.0 / 0.25 * 1.0 * 3.0 / 2.0;
        assert!((total(&ties) / expected - 1.0).abs() < 1e-6);

        // Where it shares its thickness, it is held to others by as much less.
        let mut upper = bar([2.0, 0.5], 2, 1e9);
        upper.shares = body.shares[8 * 2..].to_vec();
        let ties = weld(&upper, &bar([2.0, 0.5], 2, 1e9), 3.0);
        let expected = 1000.0 * 1e9 / 4.0 / 0.25 * 1.5 * 3.0;
        assert!((total(&ties) / expected - 1.0).abs() < 1e-6);

        let mut plain = bar([0.0, 0.0], 4, 1e9);
        assert!(fuse(&mut plain, 3.0).is_empty());
        assert!(plain.shares.iter().all(|&s| s == 1.0));
    }
}
