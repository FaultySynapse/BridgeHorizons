//! Lets the parts of sliding joints push on each other.

use std::collections::BTreeMap;

use bh_fea::{Contact, MaterialPoint, Mesh, Side, Vec2};
use bh_model::{Joint, Point};

use crate::carve::{area, outer_sides, side_nodes};
use crate::sweep::ACROSS;

/// How many times stiffer the contact is than a layer of the softer part as thick as that is deep.
/// The parts sink into each other by that much less than they are pressed together.
const FIRMNESS: f64 = 20.0;
/// Points along the edge for each element that is cut back to it.
const POINTS: f64 = 3.0;
/// Always enough for a small circle, and for a long edge few enough to stay fast.
const FEWEST: usize = 12;
const MOST: usize = 100;

/// A part in the whole mesh, for finding what touches.
pub(crate) struct Touching {
    /// Its elements that are there.
    pub elements: Vec<usize>,
    pub youngs_modulus: f64,
    /// Unbroken stretches of its outside, anticlockwise, and whether each closes into a ring.
    pub outside: Vec<(Vec<(usize, Side)>, bool)>,
}

impl Touching {
    /// `is_kept` tells for each element of the whole mesh whether it is there. `body` is the part's
    /// own mesh, which starts at `first_element` of the whole one.
    pub fn new(body: &Mesh, first_element: usize, youngs_modulus: f64, is_kept: &[bool]) -> Self {
        Self {
            elements: (first_element..first_element + body.elements.len())
                .filter(|&e| is_kept[e])
                .collect(),
            youngs_modulus,
            outside: outside(body, |e| is_kept[first_element + e])
                .into_iter()
                .map(|(line, is_closed)| {
                    let line = line.into_iter().map(|(e, side)| (first_element + e, side));
                    (line.collect(), is_closed)
                })
                .collect(),
        }
    }
}

/// The contacts of one sliding joint, given the part that is kept and the one that is cut back.
pub(crate) fn touch(
    mesh: &Mesh,
    joint: &Joint,
    kept: &Touching,
    cut: &Touching,
    width: f64,
) -> Vec<Contact> {
    if cut.elements.is_empty() {
        return Vec::new();
    }
    let total: f64 = cut.elements.iter().map(|&e| area(mesh, e)).sum();
    let size = (total / cut.elements.len() as f64).sqrt();
    let length: f64 = joint.edge.iter().map(|&[a, b]| distance(a, b)).sum();
    let count = ((POINTS * length / size).ceil() as usize).clamp(FEWEST, MOST);
    let spacing = length / count as f64;
    let softer = kept.youngs_modulus.min(cut.youngs_modulus);
    let stiffness = FIRMNESS * softer * spacing * width / (ACROSS as f64 * size);

    let mut points: Vec<Vec<MaterialPoint>> = vec![Vec::new(); kept.outside.len()];
    for (at, normal) in spread(&joint.edge, spacing) {
        // A hair outside of the space that is kept, so that it is in what is left of the other.
        let step = 1e-4 * size;
        let beside = [-step, step]
            .map(|s| [at[0] + s * normal[0], at[1] + s * normal[1]])
            .into_iter()
            .find(|&[x, y]| !joint.region.contains(Point { x, y }))
            .unwrap_or(at);
        let near = nearest_line(mesh, &kept.outside, at);
        if let (Some(line), Some(point)) = (near, find(mesh, cut, beside, size)) {
            points[line].push(point);
        }
    }
    (points.into_iter().zip(&kept.outside))
        .filter(|(points, _)| !points.is_empty())
        .map(|(points, (line, is_closed))| Contact {
            points,
            line: line.clone(),
            is_closed: *is_closed,
            stiffness,
        })
        .collect()
}

fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// Places at equal steps along an edge, with a direction across it at each.
fn spread(edge: &[[Point; 2]], spacing: f64) -> Vec<(Vec2, Vec2)> {
    let mut places = Vec::new();
    let mut next = spacing / 2.0;
    for &[a, b] in edge {
        let length = distance(a, b);
        while next < length {
            let share = next / length;
            let along = [(b.x - a.x) / length, (b.y - a.y) / length];
            places.push((
                [a.x + share * (b.x - a.x), a.y + share * (b.y - a.y)],
                [-along[1], along[0]],
            ));
            next += spacing;
        }
        next -= length;
    }
    places
}

/// The point of a part at a place, or the nearest on its outside if its mesh does not quite reach.
fn find(mesh: &Mesh, part: &Touching, at: Vec2, reach: f64) -> Option<MaterialPoint> {
    let is_near = |e: &usize| {
        let nodes = mesh.elements[*e].nodes.map(|n| mesh.nodes[n]);
        (0..2).all(|c| {
            let low = nodes.iter().map(|n| n[c]).fold(f64::INFINITY, f64::min);
            let high = nodes.iter().map(|n| n[c]).fold(f64::NEG_INFINITY, f64::max);
            low - reach <= at[c] && at[c] <= high + reach
        })
    };
    let near: Vec<usize> = part.elements.iter().copied().filter(is_near).collect();
    let exact = (near.iter()).find_map(|&element| {
        let local = mesh.locate(element, at)?;
        Some(MaterialPoint { element, local })
    });
    /// Steps along each side of an element.
    const STEPS: i32 = 8;
    let steps = || (-STEPS..=STEPS).map(|i| f64::from(i) / f64::from(STEPS));
    let around = || (near.iter()).flat_map(|&e| steps().flat_map(move |s| around_element(e, s)));
    exact.or_else(|| {
        around()
            .map(|point| {
                let [x, y] = mesh.position(point.element, point.local);
                (point, (x - at[0]).hypot(y - at[1]))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .filter(|&(_, distance)| distance <= reach)
            .map(|(point, _)| point)
    })
}

fn around_element(element: usize, s: f64) -> [MaterialPoint; 4] {
    [[s, -1.0], [1.0, s], [s, 1.0], [-1.0, s]].map(|local| MaterialPoint { element, local })
}

fn nearest_line(mesh: &Mesh, lines: &[(Vec<(usize, Side)>, bool)], [x, y]: Vec2) -> Option<usize> {
    let away = |(e, side): &(usize, Side)| {
        side_nodes(mesh, *e, *side)
            .map(|n| (mesh.nodes[n][0] - x).hypot(mesh.nodes[n][1] - y))
            .into_iter()
            .fold(f64::INFINITY, f64::min)
    };
    let distance = |i: usize| lines[i].0.iter().map(away).fold(f64::INFINITY, f64::min);
    (0..lines.len()).min_by(|&i, &j| distance(i).total_cmp(&distance(j)))
}

/// The outside of a mesh as unbroken stretches of sides, without those of elements that are not
/// there.
fn outside(mesh: &Mesh, is_kept: impl Fn(usize) -> bool) -> Vec<(Vec<(usize, Side)>, bool)> {
    let mut from: BTreeMap<usize, (usize, Side)> = (outer_sides(mesh).into_iter())
        .map(|(e, side)| (side_nodes(mesh, e, side)[0], (e, side)))
        .collect();
    let mut lines = Vec::new();
    while let Some((&start, _)) = from.first_key_value() {
        let mut ring = Vec::new();
        let mut node = start;
        while let Some((e, side)) = from.remove(&node) {
            ring.push((e, side));
            node = side_nodes(mesh, e, side)[2];
        }
        let is_there = |(e, _): &(usize, Side)| is_kept(*e);
        // Starts after a gap, if there is one, so that no stretch is cut in two.
        match ring.iter().position(|side| !is_there(side)) {
            None => lines.push((ring, node == start)),
            Some(gap) => {
                ring.rotate_left(gap);
                let stretches = ring.split(|side| !is_there(side));
                let whole = stretches.filter(|line| !line.is_empty());
                lines.extend(whole.map(|line| (line.to_vec(), false)));
            }
        }
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_outside_goes_round_once_and_breaks_where_elements_are_gone() {
        let mesh = Mesh::mapped(5, 2, 0, |s, t| [5.0 * s, 2.0 * t]);
        let [(ring, true)] = &outside(&mesh, |_| true)[..] else {
            panic!("one ring");
        };
        assert_eq!(ring.len(), 14);
        for (i, &(e, side)) in ring.iter().enumerate() {
            let (next, next_side) = ring[(i + 1) % ring.len()];
            assert_eq!(
                side_nodes(&mesh, e, side)[2],
                side_nodes(&mesh, next, next_side)[0]
            );
        }
        // Without a corner, and without one in the middle of the top.
        let lines = outside(&mesh, |e| e != 0 && e != 5);
        let mut lengths: Vec<usize> = lines.iter().map(|(line, _)| line.len()).collect();
        lengths.sort_unstable();
        assert_eq!(lengths, [3, 8]);
        assert!(lines.iter().all(|(_, is_closed)| !is_closed));
    }

    #[test]
    fn points_spread_evenly_over_a_bent_edge() {
        let corner = Point { x: 2.0, y: 0.0 };
        let edge = [
            [Point { x: 0.0, y: 0.0 }, corner],
            [corner, Point { x: 2.0, y: 1.0 }],
        ];
        let places = spread(&edge, 0.5);
        let at: Vec<Vec2> = places.iter().map(|p| p.0).collect();
        let expected = [
            [0.25, 0.0],
            [0.75, 0.0],
            [1.25, 0.0],
            [1.75, 0.0],
            [2.0, 0.25],
            [2.0, 0.75],
        ];
        assert_eq!(at, expected);
    }
}
