//! Finds parts that can move without being resisted.
//!
//! Pivots of the full stiffness matrix cannot tell this reliably: in a long structure, rounding
//! hides a free rotation behind a pivot as large as those of a sound but slender one. So treat
//! each connected piece as a rigid body and check that supports and ties hold all of them.

use std::collections::BTreeMap;

use crate::element::shape;
use crate::{MaterialPoint, Model, Stiffness, Tie, Vec2};

/// The share of a body's restraint that must be left once the others have taken theirs. It goes
/// with the square of distance: pins 1 mm apart on a 100 m part leave about 1e-10.
const FREE: f64 = 1e-12;

/// A node on a part that is free to move, if there is one. The model must be valid, and
/// `body_of` must come from [`bodies_by_element`]. `ties` are those of the model, with any more
/// that stand for its contacts.
pub(crate) fn find_loose_node(model: &Model, ties: &[Tie], body_of: &[usize]) -> Option<usize> {
    let count = body_of.iter().max().map_or(0, |b| b + 1);

    let mut nodes = vec![Vec::new(); count];
    let mut at_node = vec![Vec::new(); model.mesh.nodes.len()];
    for (element, &body) in model.mesh.elements.iter().zip(body_of) {
        for node in element.nodes {
            if !at_node[node].contains(&body) {
                at_node[node].push(body);
                nodes[body].push(node);
            }
        }
    }
    let frames = nodes
        .iter()
        .map(|nodes| Frame::around(nodes.iter().map(|&n| model.mesh.nodes[n])))
        .collect();
    let mut restraint = Restraint::new(frames);

    for &(node, axis) in &model.supports {
        let mut direction = [0.0; 2];
        direction[axis as usize] = 1.0;
        restraint.hold(&[(at_node[node][0], model.mesh.nodes[node])], direction);
    }
    // Pieces that meet at a single node are hinged there.
    for (bodies, &position) in at_node.iter().zip(&model.mesh.nodes) {
        for &other in bodies.iter().skip(1) {
            for direction in [[1.0, 0.0], [0.0, 1.0]] {
                restraint.hold(&[(bodies[0], position), (other, position)], direction);
            }
        }
    }
    for tie in ties {
        let ends = [tie.a, tie.b].map(|p| (body_of[p.element], position(model, p)));
        for direction in resisted_directions(tie.stiffness) {
            restraint.hold(&ends, direction);
        }
    }
    for &element in &model.rollers {
        restraint.hold_turn(body_of[element]);
    }
    restraint.first_free().map(|body| nodes[body][0])
}

/// Like [`find_loose_node`], for a model of which only the elements that `stays` tells of are left.
/// Only groups of joined pieces count of which `matters` says so for the elements that are not of a
/// cable. Pieces of cable that are joined to nothing but each other never do.
pub(crate) fn find_loose_solid(
    model: &Model,
    ties: &[Tie],
    stays: &[bool],
    matters: impl Fn(&[usize]) -> bool,
) -> Option<usize> {
    let mut is_solid = vec![true; stays.len()];
    for &(element, _) in model.cables.iter().flat_map(|cable| &cable.elements) {
        is_solid[element] = false;
    }
    let elements = &model.mesh.elements;
    // What a solid part or the ground is linked to, through elements and ties.
    let mut group: Vec<usize> = (0..model.mesh.nodes.len()).collect();
    fn root(group: &mut [usize], mut i: usize) -> usize {
        while group[i] != i {
            group[i] = group[group[i]];
            i = group[i];
        }
        i
    }
    let mut link = |a: usize, b: usize| {
        let (a, b) = (root(&mut group, a), root(&mut group, b));
        group[a] = b;
    };
    for (element, _) in elements.iter().zip(stays).filter(|(_, stays)| **stays) {
        element.nodes[1..]
            .iter()
            .for_each(|&n| link(element.nodes[0], n));
    }
    let ties: Vec<Tie> = (ties.iter().copied())
        .filter(|tie| stays[tie.a.element] && stays[tie.b.element])
        .collect();
    for tie in &ties {
        link(
            elements[tie.a.element].nodes[0],
            elements[tie.b.element].nodes[0],
        );
    }
    let mut solids: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for e in (0..elements.len()).filter(|&e| stays[e] && is_solid[e]) {
        let of_group = solids.entry(root(&mut group, elements[e].nodes[0]));
        of_group.or_default().push(e);
    }
    solids.retain(|_, solids| matters(solids));
    let mut counts =
        |e: usize| stays[e] && solids.contains_key(&root(&mut group, elements[e].nodes[0]));

    let mut number = vec![None; elements.len()];
    let mut left = Model::default();
    left.mesh.nodes.clone_from(&model.mesh.nodes);
    let mut is_used = vec![false; model.mesh.nodes.len()];
    for (e, element) in elements.iter().enumerate() {
        if counts(e) {
            number[e] = Some(left.mesh.elements.len());
            left.mesh.elements.push(*element);
            element.nodes.iter().for_each(|&n| is_used[n] = true);
        }
    }
    left.supports = (model.supports.iter().copied())
        .filter(|&(node, _)| is_used[node])
        .collect();
    left.rollers = model.rollers.iter().filter_map(|&e| number[e]).collect();
    let ties: Vec<Tie> = (ties.into_iter())
        .filter_map(|mut tie| {
            tie.a.element = number[tie.a.element]?;
            tie.b.element = number[tie.b.element]?;
            Some(tie)
        })
        .collect();
    find_loose_node(&left, &ties, &bodies_by_element(&left))
}

/// The piece of the mesh each element is in, numbered from 0. Elements belong together if they share a whole side.
pub(crate) fn bodies_by_element(model: &Model) -> Vec<usize> {
    let elements = &model.mesh.elements;
    let mut parent: Vec<usize> = (0..elements.len()).collect();
    fn root(parent: &mut [usize], mut i: usize) -> usize {
        while parent[i] != i {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        i
    }
    let mut sides = BTreeMap::new();
    for (i, element) in elements.iter().enumerate() {
        for side in 0..4 {
            let (a, b) = (element.nodes[side], element.nodes[(side + 1) % 4]);
            let neighbour = *sides.entry((a.min(b), a.max(b))).or_insert(i);
            let (i, neighbour) = (root(&mut parent, i), root(&mut parent, neighbour));
            parent[i] = neighbour;
        }
    }
    let mut numbers = BTreeMap::new();
    (0..elements.len())
        .map(|i| {
            let next = numbers.len();
            *numbers.entry(root(&mut parent, i)).or_insert(next)
        })
        .collect()
}

/// Nodes with no path to a support through elements and ties, which are as in
/// [`find_loose_node`].
pub(crate) fn unsupported_nodes(model: &Model, ties: &[Tie]) -> Vec<usize> {
    let nodes = model.mesh.nodes.len();
    let elements = &model.mesh.elements;
    // Elements and ties each link all of their nodes.
    let links: Vec<Vec<usize>> = (elements.iter().map(|e| e.nodes.to_vec()))
        .chain(ties.iter().map(|tie| {
            [tie.a, tie.b]
                .map(|p| elements[p.element].nodes[0])
                .to_vec()
        }))
        .collect();
    let mut links_at = vec![Vec::new(); nodes];
    for (i, link) in links.iter().enumerate() {
        for &node in link {
            links_at[node].push(i);
        }
    }
    let mut reached = vec![false; nodes];
    let mut next: Vec<usize> = model.supports.iter().map(|&(node, _)| node).collect();
    while let Some(node) = next.pop() {
        if !std::mem::replace(&mut reached[node], true) {
            let linked = links_at[node].iter().flat_map(|&i| &links[i]);
            next.extend(linked.filter(|&&n| !reached[n]));
        }
    }
    (0..nodes).filter(|&n| !reached[n]).collect()
}

fn position(model: &Model, at: MaterialPoint) -> Vec2 {
    let corners = model.mesh.corners(at.element);
    let mut p = [0.0; 2];
    for (n, corner) in shape(at.local).iter().zip(corners) {
        p[0] += n * corner[0];
        p[1] += n * corner[1];
    }
    p
}

/// Unit directions in which a symmetric stiffness pushes back.
fn resisted_directions(Stiffness { xx, xy, yy }: Stiffness) -> Vec<Vec2> {
    let (mean, half_gap) = ((xx + yy) / 2.0, ((xx - yy) / 2.0).hypot(xy));
    let (s, c) = (xy.atan2((xx - yy) / 2.0) / 2.0).sin_cos();
    let (strong, weak) = (mean + half_gap, mean - half_gap);
    let mut directions = Vec::new();
    if strong > 0.0 {
        directions.push([c, s]);
        if weak > 1e-9 * strong {
            directions.push([-s, c]);
        }
    }
    directions
}

/// Where a body turns about, and the distance that puts turning on a par with sliding.
struct Frame {
    centre: Vec2,
    radius: f64,
}

impl Frame {
    fn around(points: impl Iterator<Item = Vec2>) -> Self {
        let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for p in points {
            for axis in 0..2 {
                low[axis] = low[axis].min(p[axis]);
                high[axis] = high[axis].max(p[axis]);
            }
        }
        Self {
            centre: [(low[0] + high[0]) / 2.0, (low[1] + high[1]) / 2.0],
            radius: (high[0] - low[0]).hypot(high[1] - low[1]) / 2.0,
        }
    }
}

/// Stiffness of rigid bodies held by unit springs. Each body can slide along x and y, and turn.
struct Restraint {
    frames: Vec<Frame>,
    matrix: Vec<Vec<f64>>,
}

impl Restraint {
    fn new(frames: Vec<Frame>) -> Self {
        let size = 3 * frames.len();
        Self {
            frames,
            matrix: vec![vec![0.0; size]; size],
        }
    }

    /// Resists one body's movement at a point, or the relative movement of two.
    fn hold(&mut self, ends: &[(usize, Vec2)], direction: Vec2) {
        let mut row = Vec::with_capacity(6);
        for (&(body, position), sign) in ends.iter().zip([1.0, -1.0]) {
            let Frame { centre, radius } = self.frames[body];
            let arm = [position[0] - centre[0], position[1] - centre[1]];
            let turn = (arm[0] * direction[1] - arm[1] * direction[0]) / radius;
            for (i, value) in [direction[0], direction[1], turn].into_iter().enumerate() {
                row.push((3 * body + i, sign * value));
            }
        }
        for &(i, a) in &row {
            for &(j, b) in &row {
                self.matrix[i][j] += a * b;
            }
        }
    }

    /// Resists turning on the spot.
    fn hold_turn(&mut self, body: usize) {
        self.matrix[3 * body + 2][3 * body + 2] += 1.0;
    }

    /// Eliminates the best-held movement first, until none is left or the rest are free.
    fn first_free(mut self) -> Option<usize> {
        let k = &mut self.matrix;
        let initial: Vec<f64> = (0..k.len()).map(|i| k[i][i]).collect();
        let mut left: Vec<usize> = (0..k.len()).collect();
        while !left.is_empty() {
            let share = |i: usize| {
                if initial[i] > 0.0 {
                    k[i][i] / initial[i]
                } else {
                    0.0
                }
            };
            let (at, best) = left
                .iter()
                .map(|&i| share(i))
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .expect("not empty");
            let pivot = left.swap_remove(at);
            if best <= FREE {
                return Some(pivot / 3);
            }
            let row = k[pivot].clone();
            for &i in &left {
                let factor = row[i] / row[pivot];
                if factor != 0.0 {
                    for &j in &left {
                        k[i][j] -= factor * row[j];
                    }
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn restraint(bodies: usize) -> Restraint {
        let frame = || Frame {
            centre: [0.0, 0.0],
            radius: 50.0,
        };
        Restraint::new((0..bodies).map(|_| frame()).collect())
    }

    #[test]
    fn pins_very_close_together_still_stop_a_body_from_turning() {
        let mut r = restraint(1);
        for x in [50.0, 49.999] {
            r.hold(&[(0, [x, 0.0])], [0.0, 1.0]);
            r.hold(&[(0, [x, 0.0])], [1.0, 0.0]);
        }
        assert_eq!(r.first_free(), None);
    }

    #[test]
    fn parallel_supports_let_a_body_slide() {
        let mut r = restraint(1);
        for x in [-50.0, 0.0, 50.0] {
            r.hold(&[(0, [x, 0.0])], [0.6, 0.8]);
        }
        assert_eq!(r.first_free(), Some(0));
    }

    #[test]
    fn finds_the_free_body_among_held_ones() {
        let mut r = restraint(2);
        r.hold(&[(0, [-50.0, 0.0])], [1.0, 0.0]);
        r.hold(&[(0, [-50.0, 0.0])], [0.0, 1.0]);
        r.hold(&[(0, [50.0, 0.0])], [0.0, 1.0]);
        // Hung from one pin, so it can swing.
        for direction in [[1.0, 0.0], [0.0, 1.0]] {
            r.hold(&[(0, [0.0, 0.0]), (1, [0.0, 50.0])], direction);
        }
        assert_eq!(r.first_free(), Some(1));
    }

    #[test]
    fn finds_the_directions_a_spring_resists() {
        assert!(resisted_directions(Stiffness::uniform(0.0)).is_empty());
        assert_eq!(resisted_directions(Stiffness::uniform(2.0)).len(), 2);
        let one = resisted_directions(Stiffness::along([0.6, 0.8], 1.0));
        assert_eq!(one.len(), 1);
        assert!((one[0][0] - 0.6).abs() < 1e-12 && (one[0][1] - 0.8).abs() < 1e-12);
    }
}
