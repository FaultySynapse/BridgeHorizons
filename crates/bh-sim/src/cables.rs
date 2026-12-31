//! Members that only pull, as stretches from one joint to the next.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use bh_fea::{Cable, Contact, Loads, MaterialPoint, Mesh, Model, Vec2};

use crate::build::{GRAVITY, pieces};
use crate::carve::area;

/// Elements that only pull, each along its member. They must be as [`crate::sweep`] made them.
pub(crate) fn cable(mesh: &Mesh, elements: impl Iterator<Item = usize>) -> Cable {
    let along = |element: usize| {
        let [right_from, right_to, left_to, left_from] =
            [0, 1, 2, 3].map(|corner| mesh.nodes[mesh.elements[element].nodes[corner]]);
        [0, 1].map(|c| right_to[c] + left_to[c] - right_from[c] - left_from[c])
    };
    Cable {
        elements: elements.map(|element| (element, along(element))).collect(),
    }
}

/// Splits each cable of a model where it is joined to anything, because its pull differs from one
/// stretch to the next. Those that hang free come first. Returns how many do.
pub(crate) fn split_at_joints(model: &mut Model) -> usize {
    let ties = model.all_ties().flat_map(|tie| [tie.a, tie.b]);
    let points = model.contacts.iter().flat_map(|contact| &contact.points);
    let beside_points = (model.contacts.iter()).flat_map(|contact| touched(&model.mesh, contact));
    let joined: BTreeSet<usize> = (ties.chain(points.copied()).map(|at| at.element))
        .chain(beside_points)
        .collect();
    let (mut free, mut held) = (Vec::new(), Vec::new());
    for cable in &model.cables {
        let along: BTreeMap<usize, Vec2> = cable.elements.iter().copied().collect();
        for (stretches, is_joined) in [(&mut free, false), (&mut held, true)] {
            let elements = along
                .keys()
                .copied()
                .filter(|e| joined.contains(e) == is_joined);
            stretches.extend(
                pieces(&model.mesh, elements)
                    .into_iter()
                    .map(|piece| Cable {
                        elements: piece.into_iter().map(|e| (e, along[&e])).collect(),
                    }),
            );
        }
    }
    let count = free.len();
    free.append(&mut held);
    model.cables = free;
    count
}

/// The elements along the line of a contact that its points are at. The line is the whole outside of a
/// part, so most of it can be far from the joint.
fn touched<'a>(mesh: &'a Mesh, contact: &'a Contact) -> impl Iterator<Item = usize> + 'a {
    /// In local coordinates, so a tenth of an element. The points can be a hair outside.
    const NEAR: f64 = 0.2;
    let points: Vec<Vec2> = (contact.points.iter())
        .map(|at| mesh.position(at.element, at.local))
        .collect();
    let line = contact.line.iter().map(|&(element, _)| element);
    line.filter(move |&element| {
        (points.iter()).any(|&at| mesh.locate_within(element, at, NEAR).is_some())
    })
}

/// Adds the weight of the first `free` cables of a model where each is held, shared as by a beam that
/// rests there. `density` is that of each element.
///
/// A cable under its own weight pulls itself nearly straight, which only shows when large movement
/// counts. Without that, it would seem to sag like a very soft beam.
pub(crate) fn hang(model: &Model, free: usize, density: impl Fn(usize) -> f64, loads: &mut Loads) {
    let mesh = &model.mesh;
    let mut at_side: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (element, e) in mesh.elements.iter().enumerate() {
        for middle in &e.nodes[4..] {
            at_side.entry(*middle).or_default().push(element);
        }
    }
    let beside = |element: usize| {
        let sides = mesh.elements[element].nodes[4..].iter();
        sides
            .flat_map(|middle| &at_side[middle])
            .copied()
            .filter(move |&e| e != element)
    };
    for cable in &model.cables[..free] {
        let inside: BTreeSet<usize> = cable.elements.iter().map(|&(e, _)| e).collect();
        // Where it is held: the element there, and the one next to it in the cable.
        let ends: Vec<(usize, usize)> = (inside.iter())
            .flat_map(|&e| {
                beside(e)
                    .filter(|f| !inside.contains(f))
                    .map(move |f| (f, e))
            })
            .collect();
        let distances: Vec<BTreeMap<usize, f64>> = (ends.iter())
            .map(|&(_, first)| distances(mesh, first, |e| beside(e).filter(|f| inside.contains(f))))
            .collect();
        for &e in &inside {
            let thickness = model.sections[mesh.elements[e].section].thickness;
            let newtons = density(e) * GRAVITY * area(mesh, e) * thickness;
            let mut add = |element: usize, share: f64| {
                let middle = MaterialPoint {
                    element,
                    local: [0.0; 2],
                };
                (loads.point(model, middle, [0.0, -share * newtons]))
                    .expect("densities are finite and the loads belong to this model");
            };
            match (&ends[..], &distances[..]) {
                (&[(a, _), (b, _)], [from_a, from_b]) => {
                    let (to_a, to_b) = (from_a[&e], from_b[&e]);
                    add(a, to_b / (to_a + to_b));
                    add(b, to_a / (to_a + to_b));
                }
                // It hangs down from one place, or nothing holds it.
                (&[(a, _)], _) => add(a, 1.0),
                _ => add(e, 1.0),
            }
        }
    }
}

/// How far the middle of each element of a stretch is from its end, starting with the first element.
fn distances<I: Iterator<Item = usize>>(
    mesh: &Mesh,
    first: usize,
    beside: impl Fn(usize) -> I,
) -> BTreeMap<usize, f64> {
    let length = |element: usize| {
        let [a, b] = [7, 5].map(|n| mesh.nodes[mesh.elements[element].nodes[n]]);
        (b[0] - a[0]).hypot(b[1] - a[1])
    };
    let mut found = BTreeMap::from([(first, length(first) / 2.0)]);
    let mut next = VecDeque::from([first]);
    while let Some(element) = next.pop_front() {
        for other in beside(element) {
            if !found.contains_key(&other) {
                let distance = found[&element] + (length(element) + length(other)) / 2.0;
                found.insert(other, distance);
                next.push_back(other);
            }
        }
    }
    found
}
