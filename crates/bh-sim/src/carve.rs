//! Cuts a mesh back to the edge of another part that keeps the space they share.
//!
//! Nodes near the edge move onto it, and then every element is either kept whole or left out. So
//! the edge stays smooth, and no thin rest of an element has to carry the push there.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

use bh_fea::{Mesh, Side, Vec2};
use bh_model::{Outline, Point};

/// A node moves onto the edge from up to this share of the shortest side at it, and a little more
/// for rounding. From further away, a neighbour is nearer.
const REACH: f64 = 0.5 + 1e-6;
/// One in the space to leave comes from further, so that a thin rest of the part beyond it stays.
const REACH_FROM_INSIDE: f64 = 0.85;
/// Corners of an element that moves keep at least this share of a square corner.
const SQUARE: f64 = 0.15;

/// Each side of an element, with its two corners and the node between them, anticlockwise.
const SIDES: [(Side, [usize; 3]); 4] = [
    (Side::Bottom, [0, 4, 1]),
    (Side::Right, [1, 5, 2]),
    (Side::Top, [2, 6, 3]),
    (Side::Left, [3, 7, 0]),
];

/// The space to leave, and the pieces of its edge that run through the part.
#[derive(Default)]
pub(crate) struct Cut {
    pub regions: Vec<Outline>,
    pub edge: Vec<[Point; 2]>,
}

/// Fits the mesh to the cut, and tells which elements stay.
pub(crate) fn carve(mesh: &mut Mesh, cut: &Cut) -> Vec<bool> {
    let count = mesh.elements.len();
    if cut.regions.is_empty() || mesh.inverted_element().is_some() {
        return vec![true; count];
    }
    fit(mesh, cut);
    (0..count)
        .map(|e| share_inside(mesh, e, &cut.regions) <= 0.5)
        .collect()
}

fn fit(mesh: &mut Mesh, cut: &Cut) {
    let mut around: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (e, element) in mesh.elements.iter().enumerate() {
        for corner in &element.nodes[..4] {
            around.entry(*corner).or_default().push(e);
        }
    }
    let on_outside: BTreeSet<usize> = (outer_sides(mesh).into_iter())
        .flat_map(|(e, side)| {
            let [a, _, b] = side_nodes(mesh, e, side);
            [a, b]
        })
        .collect();
    let ends = loose_ends(&cut.edge);
    let mut moves: Vec<((u64, Reverse<bool>), usize, Vec2)> = Vec::new();
    for (&node, elements) in &around {
        let at = mesh.nodes[node];
        let is_inside = (cut.regions.iter()).any(|r| r.contains(Point { x: at[0], y: at[1] }));
        // What stays of the outside keeps its shape, so a node there only moves along it.
        let place = if on_outside.contains(&node) && !is_inside {
            nearest_of(at, ends.iter().copied())
        } else {
            nearest_on(at, &cut.edge)
        };
        let Some((place, distance)) = place else {
            continue;
        };
        let share = distance / shortest_side(mesh, node, elements);
        if share <= if is_inside { REACH_FROM_INSIDE } else { REACH } {
            // Of two rows as near as each other, the one inside moves, all the way along.
            let order = ((share * 1e5).round() as u64, Reverse(is_inside));
            moves.push((order, node, place));
        }
    }
    moves.sort_by_key(|&(order, node, _)| (order, node));

    let areas: Vec<f64> = (0..mesh.elements.len()).map(|e| area(mesh, e)).collect();
    let mut on_edge = BTreeSet::new();
    for (_, node, place) in moves {
        let elements = &around[&node];
        let old: Vec<(usize, Vec2)> = (elements.iter())
            .flat_map(|&e| mesh.elements[e].nodes)
            .map(|n| (n, mesh.nodes[n]))
            .collect();
        let shift = [0, 1].map(|c| place[c] - mesh.nodes[node][c]);
        mesh.nodes[node] = place;
        let halfway: BTreeSet<usize> = (elements.iter())
            .flat_map(|&e| SIDES.map(|(side, _)| side_nodes(mesh, e, side)))
            .filter(|[a, _, b]| *a == node || *b == node)
            .map(|[_, middle, _]| middle)
            .collect();
        for middle in halfway {
            for c in [0, 1] {
                mesh.nodes[middle][c] += shift[c] / 2.0;
            }
        }
        if elements
            .iter()
            .all(|&e| is_square_enough(mesh, e, areas[e]))
        {
            on_edge.insert(node);
        } else {
            for (n, at) in old {
                mesh.nodes[n] = at;
            }
        }
    }
    // Sides between two such nodes follow the edge where it bends.
    let along: BTreeSet<[usize; 3]> = (0..mesh.elements.len())
        .flat_map(|e| SIDES.map(|(side, _)| side_nodes(mesh, e, side)))
        .map(|[a, middle, b]| [a.min(b), middle, a.max(b)])
        .filter(|[a, _, b]| on_edge.contains(a) && on_edge.contains(b))
        .collect();
    for [a, middle, b] in along {
        let old = mesh.nodes[middle];
        let [a, b] = [a, b].map(|n| mesh.nodes[n]);
        let halfway = [0, 1].map(|c| (a[c] + b[c]) / 2.0);
        let Some((place, distance)) = nearest_on(halfway, &cut.edge) else {
            continue;
        };
        if distance < 0.25 * length(a, b) {
            mesh.nodes[middle] = place;
            if mesh.inverted_element().is_some() {
                mesh.nodes[middle] = old;
            }
        }
    }
}

/// How much of an element lies in any of some regions.
pub(crate) fn share_inside(mesh: &Mesh, element: usize, regions: &[Outline]) -> f64 {
    /// Points along each side of the element that are tried.
    const POINTS: usize = 8;
    let corners = mesh.elements[element].nodes.map(|n| mesh.nodes[n]);
    let near: Vec<&Outline> = (regions.iter())
        .filter(|region| {
            let (low, high) = region.bounds();
            let beyond = |c: usize, low: f64, high: f64| {
                corners.iter().all(|p| p[c] < low) || corners.iter().all(|p| p[c] > high)
            };
            !beyond(0, low.x, high.x) && !beyond(1, low.y, high.y)
        })
        .collect();
    if near.is_empty() {
        return 0.0;
    }
    let at = |i: usize| 2.0 * (i as f64 + 0.5) / POINTS as f64 - 1.0;
    let inside = (0..POINTS * POINTS)
        .map(|i| mesh.position(element, [at(i / POINTS), at(i % POINTS)]))
        .filter(|&[x, y]| near.iter().any(|region| region.contains(Point { x, y })))
        .count();
    inside as f64 / (POINTS * POINTS) as f64
}

pub(crate) fn side_nodes(mesh: &Mesh, element: usize, side: Side) -> [usize; 3] {
    let (_, corners) = SIDES[side as usize];
    corners.map(|i| mesh.elements[element].nodes[i])
}

/// The sides that no two elements share.
pub(crate) fn outer_sides(mesh: &Mesh) -> Vec<(usize, Side)> {
    let mut sides: BTreeMap<usize, Vec<(usize, Side)>> = BTreeMap::new();
    for e in 0..mesh.elements.len() {
        for (side, _) in SIDES {
            // The node between its corners is on no other side.
            let [_, middle, _] = side_nodes(mesh, e, side);
            sides.entry(middle).or_default().push((e, side));
        }
    }
    (sides.into_values())
        .filter(|sides| sides.len() == 1)
        .flatten()
        .collect()
}

fn is_square_enough(mesh: &Mesh, element: usize, area_before: f64) -> bool {
    let corner = |i: usize| mesh.nodes[mesh.elements[element].nodes[i % 4]];
    (0..4).all(|i| {
        let (at, next, last) = (corner(i), corner(i + 1), corner(i + 3));
        let (u, v) = (
            [0, 1].map(|c| next[c] - at[c]),
            [0, 1].map(|c| last[c] - at[c]),
        );
        u[0] * v[1] - u[1] * v[0] > SQUARE * area_before
    })
}

pub(crate) fn area(mesh: &Mesh, element: usize) -> f64 {
    let [a, b, c, d] = [0, 1, 2, 3].map(|i| mesh.nodes[mesh.elements[element].nodes[i]]);
    ((c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0])) / 2.0
}

fn shortest_side(mesh: &Mesh, node: usize, elements: &[usize]) -> f64 {
    (elements.iter())
        .flat_map(|&e| SIDES.map(|(side, _)| side_nodes(mesh, e, side)))
        .filter(|[a, _, b]| *a == node || *b == node)
        .map(|[a, _, b]| length(mesh.nodes[a], mesh.nodes[b]))
        .fold(f64::INFINITY, f64::min)
}

/// Where the edge starts and ends, which is on the outside of the part.
fn loose_ends(edge: &[[Point; 2]]) -> Vec<Vec2> {
    let ends = || edge.iter().flatten();
    ends()
        .filter(|p| ends().filter(|q| length(xy(**p), xy(**q)) < 1e-9).count() == 1)
        .map(|p| xy(*p))
        .collect()
}

fn xy(Point { x, y }: Point) -> Vec2 {
    [x, y]
}

fn length(a: Vec2, b: Vec2) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}

pub(crate) fn nearest_on(p: Vec2, edge: &[[Point; 2]]) -> Option<(Vec2, f64)> {
    let on_piece = |&[a, b]: &[Point; 2]| {
        let (a, along) = (xy(a), [b.x - a.x, b.y - a.y]);
        let squared = along[0] * along[0] + along[1] * along[1];
        let share = ((p[0] - a[0]) * along[0] + (p[1] - a[1]) * along[1]) / squared;
        let share = if squared > 0.0 {
            share.clamp(0.0, 1.0)
        } else {
            0.0
        };
        [0, 1].map(|c| a[c] + share * along[c])
    };
    nearest_of(p, edge.iter().map(on_piece))
}

fn nearest_of(p: Vec2, places: impl Iterator<Item = Vec2>) -> Option<(Vec2, f64)> {
    places
        .map(|place| (place, length(p, place)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn points<const N: usize>(places: [(f64, f64); N]) -> Vec<Point> {
        places.map(|(x, y)| Point { x, y }).to_vec()
    }

    /// Cuts a beam 6 m long and 1 m high, with square elements half a metre wide.
    fn carved(boundary: Vec<Point>, edge: &[Point]) -> (Mesh, f64) {
        let mut mesh = Mesh::mapped(12, 2, 0, |s, t| [6.0 * s, t]);
        let cut = Cut {
            regions: vec![Outline {
                boundary,
                holes: vec![],
            }],
            edge: edge.windows(2).map(|w| [w[0], w[1]]).collect(),
        };
        let kept = carve(&mut mesh, &cut);
        assert_eq!(mesh.inverted_element(), None);
        let area = (0..kept.len())
            .filter(|&e| kept[e])
            .map(|e| area(&mesh, e))
            .sum();
        (mesh, area)
    }

    #[test]
    fn a_notch_of_any_depth_is_level() {
        for depth in [0.1, 0.25, 0.3, 0.5, 0.6, 0.75, 0.9] {
            let notch = points([(-1.0, -1.0), (2.0, -1.0), (2.0, depth), (-1.0, depth)]);
            let edge = points([(2.0, 0.0), (2.0, depth), (0.0, depth)]);
            let (mesh, left) = carved(notch, &edge);
            assert!(
                (left - (6.0 - 2.0 * depth)).abs() < 0.13,
                "{left} at {depth}"
            );
            // A whole line of nodes has moved to the edge.
            let on_edge = (0..=8)
                .map(|i| [f64::from(i) * 0.25, depth])
                .filter(|&at| mesh.nodes.iter().any(|&n| length(n, at) < 1e-9))
                .count();
            assert!(on_edge >= 6, "{on_edge} at {depth}");
        }
    }

    #[test]
    fn a_cut_through_is_as_wide_as_what_goes_through() {
        for from in [2.0, 2.1, 2.25, 2.4] {
            let to = from + 1.05;
            let post = points([(from, -1.0), (to, -1.0), (to, 2.0), (from, 2.0)]);
            let mut mesh = Mesh::mapped(12, 2, 0, |s, t| [6.0 * s, t]);
            let side = |x: f64| [Point { x, y: 0.0 }, Point { x, y: 1.0 }];
            let cut = Cut {
                regions: vec![Outline {
                    boundary: post,
                    holes: vec![],
                }],
                edge: vec![side(from), side(to)],
            };
            let kept = carve(&mut mesh, &cut);
            let left: f64 = (0..kept.len())
                .filter(|&e| kept[e])
                .map(|e| area(&mesh, e))
                .sum();
            assert!((left - 4.95).abs() < 1e-9, "{left} from {from}");
        }
    }

    #[test]
    fn a_round_hole_follows_the_circle() {
        let (centre, radius) = ((3.1, 2.0), 1.4);
        let circle: Vec<Point> = (0..=72)
            .map(|i| (f64::from(i) * 5.0).to_radians())
            .map(|a| Point {
                x: centre.0 + radius * a.cos(),
                y: centre.1 + radius * a.sin(),
            })
            .collect();
        let inside: Vec<Point> = circle.iter().copied().filter(|p| p.y < 1.0).collect();
        let (mesh, left) = carved(circle[..72].to_vec(), &inside);
        // The slice of the circle below its chord at the top of the beam.
        let half = (1.0f64 / radius).acos();
        let slice = radius * radius * (half - half.sin() * half.cos());
        assert!((left - (6.0 - slice)).abs() < 0.1, "{left}");
        let on_circle = (mesh.nodes.iter())
            .filter(|n| (length(**n, [centre.0, centre.1]) - radius).abs() < 1e-2)
            .count();
        assert!(on_circle >= 7, "{on_circle}");
    }
}
