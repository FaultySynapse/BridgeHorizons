//! Meshes circles, and the material around them.
//!
//! Next to a circle, stress changes over a distance that goes with its size, which is often far less
//! than an element of the member it goes through. So the elements there make way for rings of finer
//! ones that follow the circle and share the nodes of the rest.

use std::f64::consts::TAU;

use bh_fea::{Element, Mesh, Vec2};
use bh_model::{CurveType, Joint, ModelError, PartId, Point, Site, Structure, Trimmed};

use crate::carve::{Cut, trim};
use crate::results::can_ground_break;
use crate::shapes;
use crate::sweep::{ACROSS, Swept, sweep, sweep_layer, sweep_piling};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Circle {
    pub centre: Vec2,
    pub radius: f64,
}

impl Circle {
    pub fn new((Point { x, y }, radius): (Point, f64)) -> Self {
        Self {
            centre: [x, y],
            radius,
        }
    }

    fn at(self, angle: f64) -> Vec2 {
        let (sin, cos) = angle.sin_cos();
        [
            self.centre[0] + self.radius * cos,
            self.centre[1] + self.radius * sin,
        ]
    }

    fn angle_of(self, p: Vec2) -> f64 {
        (p[1] - self.centre[1]).atan2(p[0] - self.centre[0])
    }

    /// Whether a node of a hole that was made for it lies on its edge.
    pub fn has_on_edge(self, p: Vec2) -> bool {
        (self.distance_to(p) - self.radius).abs() < 1e-6 * self.radius
    }

    fn distance_to(self, p: Vec2) -> f64 {
        (p[0] - self.centre[0]).hypot(p[1] - self.centre[1])
    }
}

/// The mesh of a part with fine elements around the circles that slide in it, and what is still to be
/// cut from it. What is trimmed from it, out of `trimmed` for each member, is gone already.
pub(crate) fn mesh_shape(
    structure: &Structure,
    site: &Site,
    joints: &[Joint],
    trimmed: &[Trimmed],
    part: PartId,
) -> Result<(Swept, Cut), ModelError> {
    let (mut swept, cut) = mesh_whole(structure, site, joints, trimmed, part)?;
    if let PartId::Member(member) = part {
        let kept = trim(&mut swept.mesh, &trimmed[member]);
        // The ends of a ring can only be held together while they are its first and last elements.
        let ends = kept
            .iter()
            .take(swept.across)
            .chain(kept.iter().rev().take(swept.across));
        swept.ends_touch &= ends.into_iter().all(|&kept| kept);
    }
    Ok((swept, cut))
}

/// The same, before anything is trimmed from it.
fn mesh_whole(
    structure: &Structure,
    site: &Site,
    joints: &[Joint],
    trimmed: &[Trimmed],
    part: PartId,
) -> Result<(Swept, Cut), ModelError> {
    let shape = match part {
        PartId::Member(member) => &structure.members[member],
        PartId::Anchor(anchor) => &site.anchors[anchor].body,
    };
    let own_mesh = (shape.as_circle().map(|circle| disc(Circle::new(circle))))
        .or_else(|| shapes::mesh(&shape.as_shape()?));
    if let Some(mesh) = own_mesh {
        shape.outline()?;
        let swept = Swept {
            grid_nodes: mesh.nodes.len(),
            mesh,
            across: ACROSS,
            laps: false,
            ends_touch: false,
            right: Vec::new(),
            ends: [Vec::new(), Vec::new()],
            holes: Vec::new(),
        };
        return Ok((swept, Cut::new(joints, part)));
    }
    let mut edges = Cut::new(joints, part).edge;
    if let PartId::Member(member) = part {
        edges.extend(&trimmed[member].edge);
    }
    let is_piling =
        matches!(part, PartId::Anchor(_)) && can_ground_break(&shape.material.properties());
    let mut swept = if shape.curve == CurveType::Layer {
        let joined = (joints.iter()).filter(|joint| joint.between.contains(&part));
        let joined: Vec<[f64; 2]> = (joined)
            .map(|joint| {
                (joint.region.boundary.iter())
                    .fold([f64::INFINITY, f64::NEG_INFINITY], |[a, b], p| {
                        [a.min(p.x), b.max(p.x)]
                    })
            })
            .collect();
        sweep_layer(shape, &joined)?
    } else if is_piling {
        sweep_piling(shape, &edges)?
    } else {
        sweep(shape, 0, &edges)?
    };
    let around = |joint: &Joint| -> Option<Circle> {
        let cuts = joint.cuts_back();
        let PartId::Member(kept) = joint.kept else {
            return None;
        };
        // What is left of a trimmed circle does not fill a round hole.
        let is_whole = trimmed[kept].regions.is_empty();
        (cuts && is_whole && joint.between.contains(&part) && joint.kept != part)
            .then(|| structure.members[kept].as_circle().map(Circle::new))
            .flatten()
    };
    let circles: Vec<Circle> = joints.iter().filter_map(around).collect();
    if circles.is_empty()
        || swept.laps
        || swept.ends_touch
        || swept.mesh.inverted_element().is_some()
    {
        return Ok((swept, Cut::new(joints, part)));
    }
    swept.holes = surround(&mut swept.mesh, swept.across, &circles);
    let left: Vec<Joint> = (joints.iter())
        .filter(|joint| joint.between.contains(&part))
        .filter(|joint| around(joint).is_none_or(|circle| !swept.holes.contains(&circle)))
        .cloned()
        .collect();
    Ok((swept, Cut::new(&left, part)))
}

/// A square in the middle with a ring around it.
pub(crate) fn disc(circle: Circle) -> Mesh {
    /// Elements along each side of the square.
    const SQUARE: usize = 4;
    /// How far each side is from the centre, as a share of the radius.
    const OUT: f64 = 0.5;
    let Circle { centre, radius } = circle;
    let mut mesh = Mesh::mapped(SQUARE, SQUARE, 0, |s, t| {
        // Sides bulge halfway towards the circle, so that the corners stay open.
        let [x, y] = [2.0 * s - 1.0, 2.0 * t - 1.0];
        let bulge = |along: f64| 1.0 + 0.2 * (1.0 - along * along);
        [
            centre[0] + radius * OUT * x * bulge(y),
            centre[1] + radius * OUT * y * bulge(x),
        ]
    });
    let element = |along: usize, across: usize| mesh.elements[along * SQUARE + across].nodes;
    let last = SQUARE - 1;
    let sides = (0..SQUARE).map(|i| side(element(i, 0), 0));
    let sides = sides.chain((0..SQUARE).map(|i| side(element(last, i), 1)));
    let sides = sides.chain((0..SQUARE).rev().map(|i| side(element(i, last), 2)));
    let sides = sides.chain((0..SQUARE).rev().map(|i| side(element(0, i), 3)));
    let sides: Vec<[usize; 3]> = sides.collect();
    let count = sides.len();
    let first = circle.angle_of(mesh.nodes[sides[0][0]]);
    let around = |step: usize| circle.at(first + TAU * step as f64 / (2 * count) as f64);
    let outer: Vec<usize> = add_all(&mut mesh, (0..2 * count).map(around));
    let spokes: Vec<usize> = (0..count)
        .map(|i| add_middle(&mut mesh, sides[i][0], outer[2 * i]))
        .collect();
    for (i, [a, middle, b]) in sides.into_iter().enumerate() {
        let next = (i + 1) % count;
        let (c, d) = (outer[2 * next], outer[2 * i]);
        mesh.elements.push(Element {
            nodes: [
                b,
                a,
                d,
                c,
                middle,
                spokes[i],
                outer[2 * i + 1],
                spokes[next],
            ],
            section: 0,
        });
    }
    mesh
}

/// Makes a hole in a mesh that [`crate::sweep`] made in one grid of `across` rows, with fine elements around it,
/// for each circle that has room for them. Returns those. The nodes that were there stay, though some
/// have no element any more, and so does the order of the elements that are left.
pub(crate) fn surround(mesh: &mut Mesh, across: usize, circles: &[Circle]) -> Vec<Circle> {
    let columns = mesh.elements.len() / across;
    let mut taken = vec![false; columns];
    let mut done = Vec::new();
    for &circle in circles {
        let Some(patch) = Patch::around(mesh, across, circle, columns) else {
            continue;
        };
        if patch.columns.clone().any(|column| taken[column]) {
            continue;
        }
        let mut finer = mesh.clone();
        let before = finer.elements.len();
        patch.fill(&mut finer);
        if (before..finer.elements.len()).any(|e| finer.is_inverted(e)) {
            continue;
        }
        *mesh = finer;
        taken[patch.columns].fill(true);
        done.push(circle);
    }
    let mut index = 0..mesh.elements.len();
    mesh.elements.retain(|_| {
        let column = index.next().expect("one each") / across;
        column >= columns || !taken[column]
    });
    done
}

/// Whole columns of a grid around a circle.
struct Patch {
    circle: Circle,
    columns: std::ops::Range<usize>,
    /// The sides around it, anticlockwise.
    sides: Vec<[usize; 3]>,
    section: usize,
}

impl Patch {
    fn around(mesh: &Mesh, across: usize, circle: Circle, columns: usize) -> Option<Self> {
        /// Thinnest that the material may be next to the circle, as a share of its radius.
        const THINNEST: f64 = 0.1;
        /// How far away the patch ends, in radii, unless the member does first.
        const FAR: f64 = 1.8;
        let element = |column: usize, row: usize| mesh.elements[column * across + row].nodes;
        // Lines across the member, the first before each column and the second after it.
        let nearest_on = |column: usize, which: usize| {
            (0..across)
                .flat_map(|row| side(element(column, row), which))
                .map(|n| circle.distance_to(mesh.nodes[n]))
                .fold(f64::INFINITY, f64::min)
        };
        let middle = (0..columns).min_by(|&a, &b| {
            let away = |column: usize| nearest_on(column, 1).min(nearest_on(column, 3));
            away(a).total_cmp(&away(b))
        })?;
        // As long as the member is deep, so that it is about square.
        let line = [element(middle, 0)[0], element(middle, across - 1)[3]].map(|n| mesh.nodes[n]);
        let depth = (line[1][0] - line[0][0]).hypot(line[1][1] - line[0][1]);
        let far = (FAR * circle.radius).max(0.45 * depth);
        // The circle can lie on either side of the lines next to it.
        let mut from = middle;
        while from > 0 && (from + 1 > middle || nearest_on(from, 3) < far) {
            from -= 1;
        }
        let mut to = middle;
        while to + 1 < columns && (to < middle + 1 || nearest_on(to, 1) < far) {
            to += 1;
        }
        let bottom = (from..=to).map(|column| side(element(column, 0), 0));
        let right = (0..across).map(|row| side(element(to, row), 1));
        let top = (from..=to)
            .rev()
            .map(|column| side(element(column, across - 1), 2));
        let left = (0..across).rev().map(|row| side(element(from, row), 3));
        let sides: Vec<[usize; 3]> = bottom.chain(right).chain(top).chain(left).collect();
        let mut turned = 0.0;
        for &[a, middle, b] in &sides {
            let [a, middle, b] = [a, middle, b].map(|n| mesh.nodes[n]);
            // Its nearest point can be between nodes.
            let quarters = [0.25, 0.5, 0.75].map(|s| on_side([a, middle, b], s));
            let nearest = [a, middle, b].into_iter().chain(quarters);
            if nearest
                .map(|p| circle.distance_to(p))
                .fold(f64::INFINITY, f64::min)
                < (1.0 + THINNEST) * circle.radius
            {
                return None;
            }
            for (from, to) in [(a, middle), (middle, b)] {
                let turn = (circle.angle_of(to) - circle.angle_of(from)).rem_euclid(TAU);
                if turn > TAU / 2.0 {
                    return None;
                }
                turned += turn;
            }
        }
        // Not around it, or not in full view of it.
        if (turned - TAU).abs() > 1e-6 {
            return None;
        }
        Some(Self {
            circle,
            columns: from..to + 1,
            sides,
            section: mesh.elements[from * across].section,
        })
    }

    /// Adds rings of elements from the sides of the patch in to the circle. The first makes three
    /// of each side.
    fn fill(&self, mesh: &mut Mesh) {
        const PARTS: usize = 3;
        let count = self.sides.len() * PARTS;
        let sides: Vec<[Vec2; 3]> = (self.sides.iter())
            .map(|side| side.map(|n| mesh.nodes[n]))
            .collect();
        // Two steps for each element around the circle, and so far from the patch to the circle.
        let place = |step: usize, share: f64| {
            let along = (step % (2 * PARTS)) as f64 / (2 * PARTS) as f64;
            let from = on_side(sides[step / (2 * PARTS) % sides.len()], along);
            let to = self.circle.at(self.circle.angle_of(from));
            [0, 1].map(|c| from[c] + (to[c] - from[c]) * share)
        };
        let shares = self.shares(&sides);
        let ring = |mesh: &mut Mesh, share: f64| -> Vec<usize> {
            add_all(mesh, (0..2 * count).map(|step| place(step, share)))
        };
        let quad = |[a, b, c, d]: [usize; 4], [ab, bc, cd, da]: [usize; 4]| Element {
            nodes: [a, b, c, d, ab, bc, cd, da],
            section: self.section,
        };

        let mut outer = ring(mesh, shares[1]);
        let spokes: Vec<usize> = (self.sides.iter().enumerate())
            .map(|(i, side)| add_middle(mesh, side[0], outer[2 * PARTS * i]))
            .collect();
        let halfway = shares[1] / 2.0;
        for (i, &[a, middle, b]) in self.sides.iter().enumerate() {
            let step = 2 * PARTS * i;
            let at = |k: usize| outer[(step + k) % (2 * count)];
            let [q, r] = [2, 4].map(|k| add(mesh, place(step + k, halfway)));
            let [p, s] = [spokes[i], spokes[(i + 1) % self.sides.len()]];
            let [aq, qr, rb, qp, rs] = [(a, q), (q, r), (r, b), (q, at(2)), (r, at(4))]
                .map(|(a, b)| add_middle(mesh, a, b));
            mesh.elements.extend([
                quad([a, b, r, q], [middle, rb, qr, aq]),
                quad([a, q, at(2), at(0)], [aq, qp, at(1), p]),
                quad([q, r, at(4), at(2)], [qr, rs, at(3), qp]),
                quad([r, b, at(6), at(4)], [rb, s, at(5), rs]),
            ]);
        }
        for w in shares[1..].windows(2) {
            let inner = ring(mesh, w[1]);
            let spokes: Vec<usize> = (0..count)
                .map(|i| add_middle(mesh, outer[2 * i], inner[2 * i]))
                .collect();
            for i in 0..count {
                let next = (i + 1) % count;
                mesh.elements.push(quad(
                    [outer[2 * i], outer[2 * next], inner[2 * next], inner[2 * i]],
                    [outer[2 * i + 1], spokes[next], inner[2 * i + 1], spokes[i]],
                ));
            }
            outer = inner;
        }
    }

    /// Where rings end, as shares of the way in. They get thinner towards the circle.
    fn shares(&self, sides: &[[Vec2; 3]]) -> Vec<f64> {
        /// Thickness of the last ring, in radii.
        const FINEST: f64 = 0.3;
        const GROWTH: f64 = 2.5;
        let Circle { radius, .. } = self.circle;
        let mean = sides
            .iter()
            .map(|side| self.circle.distance_to(side[1]))
            .sum::<f64>()
            / sides.len() as f64;
        let mut thickness = vec![FINEST * radius];
        let mut total = thickness[0];
        while thickness.len() < 2 || (total < mean - radius && thickness.len() < 8) {
            thickness.push(GROWTH * thickness[thickness.len() - 1]);
            total += thickness[thickness.len() - 1];
        }
        let mut shares = vec![0.0];
        for ring in thickness.iter().rev() {
            shares.push(shares[shares.len() - 1] + ring / total);
        }
        let last = shares.len() - 1;
        shares[last] = 1.0;
        shares
    }
}

/// The corners of a side and the node between them: the bottom, right, top or left one.
fn side(nodes: [usize; 8], which: usize) -> [usize; 3] {
    [nodes[which], nodes[4 + which], nodes[(which + 1) % 4]]
}

/// A point on a side that curves through three points.
fn on_side([a, middle, b]: [Vec2; 3], share: f64) -> Vec2 {
    let weights = [
        (1.0 - share) * (1.0 - 2.0 * share),
        4.0 * share * (1.0 - share),
        share * (2.0 * share - 1.0),
    ];
    [0, 1].map(|c| weights[0] * a[c] + weights[1] * middle[c] + weights[2] * b[c])
}

fn add(mesh: &mut Mesh, node: Vec2) -> usize {
    mesh.nodes.push(node);
    mesh.nodes.len() - 1
}

fn add_all(mesh: &mut Mesh, nodes: impl Iterator<Item = Vec2>) -> Vec<usize> {
    nodes.map(|node| add(mesh, node)).collect()
}

fn add_middle(mesh: &mut Mesh, a: usize, b: usize) -> usize {
    let [p, q] = [a, b].map(|n| mesh.nodes[n]);
    add(mesh, [(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0])
}

#[cfg(test)]
pub(crate) mod tests {
    use std::f64::consts::PI;

    use bh_model::{CurveType, MaterialId, Member, Placement, Station};

    use super::*;

    pub(crate) fn total(mesh: &Mesh) -> f64 {
        // Sides curve, so go along each in many steps.
        const STEPS: usize = 8;
        let twice = |[a, b]: [Vec2; 2]| a[0] * b[1] - a[1] * b[0];
        let along = |nodes: [Vec2; 3]| -> f64 {
            let at = |i: usize| on_side(nodes, i as f64 / STEPS as f64);
            (0..STEPS).map(|i| twice([at(i), at(i + 1)])).sum()
        };
        let sides = (mesh.elements.iter()).flat_map(|e| (0..4).map(|which| side(e.nodes, which)));
        let doubled: f64 = sides.map(|side| along(side.map(|n| mesh.nodes[n]))).sum();
        doubled / 2.0
    }

    /// Checks the area, and that elements share their sides.
    pub(crate) fn assert_sound(mesh: &Mesh, expected: f64) {
        assert_eq!(mesh.inverted_element(), None);
        let area = total(mesh);
        assert!(
            (area / expected - 1.0).abs() < 1e-3,
            "{area} not {expected}"
        );
        // Every side is on the outside or between two elements, and shares all three nodes.
        let mut sides = std::collections::BTreeMap::new();
        for element in &mesh.elements {
            for which in 0..4 {
                let [a, middle, b] = side(element.nodes, which);
                let same = sides.entry((a.min(b), a.max(b))).or_insert((middle, 0));
                assert_eq!(same.0, middle);
                same.1 += 1;
            }
        }
        assert!(sides.values().all(|(_, count)| *count <= 2));
    }

    fn member(points: &[(f64, f64, f64)]) -> Member {
        let station = |&(x, y, height): &(f64, f64, f64)| Station {
            position: Point { x, y },
            height,
        };
        Member {
            material: MaterialId::Steel,
            curve: CurveType::Smooth,
            stations: points.iter().map(station).collect(),
            road: false,
            placement: Placement::default(),
        }
    }

    #[test]
    fn a_disc_is_round() {
        for radius in [0.1, 2.0] {
            let circle = Circle {
                centre: [3.0, -1.0],
                radius,
            };
            assert_sound(&disc(circle), PI * radius * radius);
        }
    }

    #[test]
    fn a_member_gets_a_round_hole_with_fine_elements_around_it() {
        let beam = member(&[(0.0, 0.0, 1.0), (10.0, 0.0, 1.0)]);
        let arch = member(&[(0.0, 0.0, 1.0), (5.0, 2.5, 0.8), (10.0, 0.0, 1.5)]);
        for (member, centre) in [
            (&beam, [4.1, 0.0]),
            (&beam, [4.25, 0.1]),
            (&beam, [9.3, 0.0]),
            (&beam, [0.6, -0.1]),
            (&arch, [5.0, 2.5]),
            (&arch, [5.2, 2.46]),
        ] {
            for radius in [0.05, 0.1, 0.2, 0.3] {
                let circle = Circle { centre, radius };
                let mut mesh = sweep(member, 0, &[]).unwrap().mesh;
                let whole = total(&mesh);
                assert_eq!(
                    surround(&mut mesh, ACROSS, &[circle]),
                    [circle],
                    "{circle:?}"
                );
                assert_sound(&mesh, whole - PI * radius * radius);
                let next_to_it = (mesh.elements.iter())
                    .filter(|e| {
                        let on =
                            |n: &usize| (circle.distance_to(mesh.nodes[*n]) - radius).abs() < 1e-9;
                        e.nodes[..4].iter().filter(|n| on(n)).count() == 2
                    })
                    .count();
                assert!(next_to_it >= 24, "{next_to_it}");
            }
        }
    }

    #[test]
    fn only_a_circle_with_room_around_it_gets_a_hole() {
        let beam = member(&[(0.0, 0.0, 1.0), (10.0, 0.0, 1.0)]);
        let circle = |x: f64, y: f64, radius: f64| Circle {
            centre: [x, y],
            radius,
        };
        let holes =
            |circles: &[Circle]| surround(&mut sweep(&beam, 0, &[]).unwrap().mesh, ACROSS, circles);
        for off in [
            circle(0.0, 0.0, 0.2),
            circle(5.0, 0.4, 0.2),
            circle(5.0, 0.0, 0.6),
            circle(5.0, 3.0, 0.2),
        ] {
            assert_eq!(holes(&[off]), []);
        }
        let [a, near, b] = [2.0, 2.4, 8.0].map(|x| circle(x, 0.0, 0.2));
        assert_eq!(holes(&[a, near, b]), [a, b]);
    }
}
