//! Lets parts push on each other where one is cut back to the other, and glues or bolts them there.

use std::collections::BTreeMap;
use std::f64::consts::TAU;

use bh_fea::{Bond, Contact, MaterialPoint, Mesh, Side, Spot, Stiffness, Tie, Vec2};
use bh_model::{Joint, Material, Outline, Point};

use crate::carve::{area, outer_sides, side_nodes};
use crate::sweep::ACROSS;

/// How many times stiffer the contact is than a layer of the softer part as thick as that is deep.
/// The parts sink into each other by that much less than they are pressed together.
const FIRMNESS: f64 = 20.0;
/// Points along the edge for each element of the finer part.
const POINTS: f64 = 3.0;
/// For each stretch without a corner.
const FEWEST: f64 = 3.0;
/// For a whole joint, about.
const MOST: f64 = 80.0;
/// A spot of glue stands for at most this many of them, where the mesh misses others.
const MOST_SHARED: f64 = 3.0;

/// A part in the whole mesh, for finding what touches.
pub(crate) struct Touching {
    /// Its elements that are there.
    pub elements: Vec<usize>,
    pub material: Material,
    /// Unbroken stretches of its outside, anticlockwise, and whether each closes into a ring.
    pub outside: Vec<(Vec<(usize, Side)>, bool)>,
}

impl Touching {
    /// `is_kept` tells for each element of the whole mesh whether it is there. `body` is the part's
    /// own mesh, which starts at `first_element` of the whole one.
    pub fn new(body: &Mesh, first_element: usize, material: Material, is_kept: &[bool]) -> Self {
        Self {
            elements: (first_element..first_element + body.elements.len())
                .filter(|&e| is_kept[e])
                .collect(),
            material,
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

/// How the part that is cut back is held to the edge of the one that is kept.
#[derive(Default)]
pub(crate) struct Edge {
    pub contacts: Vec<Contact>,
    /// Its glue, if any.
    pub bond: Option<Bond>,
}

/// The edge of one joint, given the part that is kept and the one that is cut back. The ground is not cut
/// for what is bolted to it, and then the points are just inside of its material. `gone` is what
/// each of them, in that order, gives up in other joints. There is nothing to glue there.
pub(crate) fn touch(
    mesh: &Mesh,
    joint: &Joint,
    kept: &Touching,
    cut: &Touching,
    [gone_from_kept, gone_from_cut]: &[Vec<&Outline>; 2],
    width: f64,
) -> Edge {
    if cut.elements.is_empty() || kept.elements.is_empty() {
        return Edge::default();
    }
    let size_of = |part: &Touching| {
        let total: f64 = part.elements.iter().map(|&e| area(mesh, e)).sum();
        (total / part.elements.len() as f64).sqrt()
    };
    let size = size_of(cut);
    let softer = (kept.material.youngs_modulus).min(cut.material.youngs_modulus);
    // A hair outside of the space that is kept, so that it is in what is left of the other.
    let step = 1e-4 * size;
    let runs = runs(&joint.edge);
    let whole: f64 = runs.iter().map(|run| length(run)).sum();
    // Along a long edge few enough to stay fast, and along a short one always enough.
    let widest = (size.min(size_of(kept)) / POINTS).max(whole / MOST);
    let mut contacts = Vec::new();
    let glue = joint.bond(&kept.material, &cut.material);
    let mut spots = Vec::new();
    for run in &runs {
        let length = length(run);
        let count = (length / widest).ceil().max(FEWEST);
        let spacing = length / count;
        let mut points: Vec<Vec<MaterialPoint>> = vec![Vec::new(); kept.outside.len()];
        let mut glued = Vec::new();
        let mut places = 0;
        for (at, normal) in spread(run, spacing) {
            let outwards = [normal, normal.map(|c| -c)].into_iter().find(|&[x, y]| {
                let [x, y] = [at[0] + step * x, at[1] + step * y];
                !joint.region.contains(Point { x, y })
            });
            let beside = outwards.map_or(at, |[x, y]| [at[0] + step * x, at[1] + step * y]);
            let near = nearest_line(mesh, &kept.outside, at);
            if let (Some(line), Some(point)) = (near, find(mesh, cut, beside)) {
                points[line].push(point);
            }
            // Both at the very same place, or the two would seem to come apart when they turn.
            // Each on its own side, because what is gone can end right at the edge.
            let within = [2.0 * at[0] - beside[0], 2.0 * at[1] - beside[1]];
            let is_gone = |gone: &[&Outline], [x, y]: Vec2| {
                gone.iter().any(|gone| gone.contains(Point { x, y }))
            };
            if glue.is_none() || is_gone(gone_from_kept, within) || is_gone(gone_from_cut, beside) {
                continue;
            }
            places += 1;
            if let (Some(a), Some(b)) = (find(mesh, cut, at), find(mesh, kept, at)) {
                glued.push((a, b, outwards));
            }
        }
        if let Some(glue) = glue {
            // The mesh can miss a corner of the part that is cut back. The rest holds as much more,
            // so that a small move does not change how much the joint can take.
            let share = (f64::from(places) / glued.len() as f64).min(MOST_SHARED);
            let stiffness = Stiffness::uniform(glue.stiffness * share * spacing * width);
            spots.extend(glued.into_iter().map(|(a, b, facing)| Spot {
                tie: Tie { a, b, stiffness },
                facing,
            }));
        }
        let touching = points.into_iter().zip(&kept.outside);
        contacts.extend(touching.filter(|(points, _)| !points.is_empty()).map(
            |(points, (line, is_closed))| Contact {
                points,
                line: line.clone(),
                is_closed: *is_closed,
                stiffness: FIRMNESS * softer * spacing * width / (ACROSS as f64 * size),
            },
        ));
    }
    let bond = glue.filter(|_| !spots.is_empty()).map(|glue| Bond {
        spots,
        limit: glue.limit(),
    });
    Edge { contacts, bond }
}

fn length(run: &[[Point; 2]]) -> f64 {
    run.iter().map(|&[a, b]| distance(a, b)).sum()
}

/// The edge in stretches without a corner, so that none is too short to get a point.
fn runs(edge: &[[Point; 2]]) -> Vec<Vec<[Point; 2]>> {
    /// Radians. Curves are drawn in shorter steps than this.
    const CORNER: f64 = 0.25;
    let goes_on = |[a, b]: [Point; 2], [c, d]: [Point; 2]| {
        let direction = |a: Point, b: Point| (b.y - a.y).atan2(b.x - a.x);
        let turn = (direction(c, d) - direction(a, b)).rem_euclid(TAU);
        distance(b, c) < 1e-9 && turn.min(TAU - turn) < CORNER
    };
    let mut runs: Vec<Vec<[Point; 2]>> = Vec::new();
    for &piece in edge.iter().filter(|[a, b]| distance(*a, *b) > 1e-9) {
        match runs.last_mut() {
            Some(run) if goes_on(run[run.len() - 1], piece) => run.push(piece),
            _ => runs.push(vec![piece]),
        }
    }
    // The list may start in the middle of a stretch.
    if runs.len() > 1 && goes_on(*runs[runs.len() - 1].last().expect("not empty"), runs[0][0]) {
        let mut last = runs.pop().expect("more than one");
        last.append(&mut runs[0]);
        runs[0] = last;
    }
    runs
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

/// The point of a part at a place. Where its mesh does not quite reach, one that moves with the
/// nearest element.
fn find(mesh: &Mesh, part: &Touching, at: Vec2) -> Option<MaterialPoint> {
    /// In local coordinates, so a tenth of an element.
    const GAP: f64 = 0.2;
    let is_near = |e: &usize| {
        let nodes = mesh.elements[*e].nodes.map(|n| mesh.nodes[n]);
        (0..2).all(|c| {
            let low = nodes.iter().map(|n| n[c]).fold(f64::INFINITY, f64::min);
            let high = nodes.iter().map(|n| n[c]).fold(f64::NEG_INFINITY, f64::max);
            let reach = GAP * (high - low);
            low - reach <= at[c] && at[c] <= high + reach
        })
    };
    let outside = |point: &MaterialPoint| point.local[0].abs().max(point.local[1].abs());
    (part.elements.iter().copied().filter(is_near))
        .filter_map(|element| {
            let local = mesh.locate_within(element, at, GAP)?;
            Some(MaterialPoint { element, local })
        })
        .min_by(|a, b| outside(a).total_cmp(&outside(b)))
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
    fn an_edge_is_parted_at_its_corners_and_not_where_the_list_starts() {
        let corners = [(1.0, 0.0), (2.0, 0.0), (2.0, 1.0), (0.0, 1.0), (0.0, 0.0)];
        let edge: Vec<[Point; 2]> = (0..5)
            .map(|i| [corners[i], corners[(i + 1) % 5]].map(|(x, y)| Point { x, y }))
            .collect();
        let lengths: Vec<f64> = runs(&edge).iter().map(|run| length(run)).collect();
        assert_eq!(lengths, [2.0, 1.0, 2.0, 1.0]);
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
