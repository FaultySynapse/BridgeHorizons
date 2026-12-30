//! Meshes ovals and polygons. Each is made in the box that the shape fills, and then stretched with it.

use bh_fea::{Mesh, Vec2};
use bh_model::{Point, Shape};

use crate::round::{Circle, disc};

/// A shape this many times as long as it is wide gets smaller elements, which are stretched with it.
const LONG: f64 = 3.0;

pub(crate) fn mesh(shape: &Shape) -> Mesh {
    let is_long = shape.stretch() > LONG;
    let mut mesh = match shape.corners() {
        Some(corners) => {
            // Each corner has as many, so a shape with few corners needs more.
            let steps = if is_long || corners.len() < 4 { 4 } else { 3 };
            polygon(&corners, steps)
        }
        None => {
            let circle = Circle {
                centre: [0.0; 2],
                radius: 1.0,
            };
            disc(circle, if is_long { 2 } else { 1 })
        }
    };
    for node in &mut mesh.nodes {
        let [x, y] = *node;
        let Point { x, y } = shape.at(Point { x, y });
        *node = [x, y];
    }
    mesh
}

/// A grid at each corner, up to halfway along both sides there and to the middle of the polygon. The
/// polygon must bulge outwards everywhere, with its corners given clockwise. Each grid has as many `steps`
/// both ways.
fn polygon(corners: &[Point], steps: usize) -> Mesh {
    let count = corners.len();
    let corner = |i: usize| {
        let Point { x, y } = corners[count - 1 - i % count];
        [x, y]
    };
    let halfway = |a: Vec2, b: Vec2| between(a, b, 0.5);
    let sum = (0..count).map(corner).fold([0.0; 2], add);
    let middle = sum.map(|c| c / count as f64);
    let mut mesh = Mesh::default();
    for i in 0..count {
        let (before, at, after) = (corner(i + count - 1), corner(i), corner(i + 1));
        let (from, to) = (halfway(before, at), halfway(at, after));
        let grid = Mesh::mapped(steps, steps, 0, |s, t| {
            between(between(at, to, s), between(from, middle, s), t)
        });
        join(&mut mesh, &grid);
    }
    mesh
}

/// Adds a mesh that shares the nodes where the two meet.
fn join(mesh: &mut Mesh, other: &Mesh) {
    /// Next to a box two across.
    const SAME: f64 = 1e-9;
    let numbers: Vec<usize> = (other.nodes.iter())
        .map(|node| {
            let is_same = |at: &Vec2| (at[0] - node[0]).hypot(at[1] - node[1]) < SAME;
            mesh.nodes.iter().position(is_same).unwrap_or_else(|| {
                mesh.nodes.push(*node);
                mesh.nodes.len() - 1
            })
        })
        .collect();
    (mesh.elements).extend(other.elements.iter().map(|element| bh_fea::Element {
        nodes: element.nodes.map(|node| numbers[node]),
        ..*element
    }));
}

fn add(a: Vec2, b: Vec2) -> Vec2 {
    [a[0] + b[0], a[1] + b[1]]
}

fn between(a: Vec2, b: Vec2, share: f64) -> Vec2 {
    [0, 1].map(|c| a[c] + (b[c] - a[c]) * share)
}

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, MaterialId, Member, Station};

    use super::*;
    use crate::round::tests::assert_sound;

    #[test]
    fn meshes_fill_their_shape_however_it_is_stretched_and_turned() {
        use CurveType::{Hexagon, Octagon, Oval, Triangle};
        for curve in [Oval, Triangle, Hexagon, Octagon] {
            for height in [0.3, 2.0, 6.0, 40.0] {
                for (x, y) in [(4.0, 0.0), (-3.0, 3.0), (0.0, -5.0)] {
                    let end = |x: f64, y: f64| Station {
                        position: Point { x, y },
                        height,
                    };
                    let member = Member {
                        material: MaterialId::Steel,
                        curve,
                        stations: vec![end(20.0, 7.0), end(20.0 + x, 7.0 + y)],
                        road: false,
                    };
                    let area = if curve == Oval {
                        std::f64::consts::PI / 4.0 * height * x.hypot(y)
                    } else {
                        member.area().unwrap()
                    };
                    assert_sound(&mesh(&member.as_shape().unwrap()), area);
                }
            }
        }
    }
}
