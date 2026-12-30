//! Finds what a test load stands on, and spreads its weight there.

use std::collections::BTreeMap;

use bh_fea::{MaterialPoint, Mesh};
use bh_model::{Point, TestLoad};

use crate::overlaps::Overlaps;

/// Metres along the structure that a load presses on. A single point would press infinitely hard.
///
/// PLACEHOLDER: about the length of road under a heavy axle pair.
const FOOTPRINT: f64 = 1.0;
/// Points that share the weight, evenly along the footprint. At the end of a member, those still on
/// it carry all of the weight.
const SPREAD: usize = 10;
/// Two heights closer than this are the same, in metres.
const SAME: f64 = 1e-6;

/// Where a load stands.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Footing {
    /// The middle.
    pub middle: MaterialPoint,
    /// Each carries the same share of the weight.
    pub spread: Vec<MaterialPoint>,
}

/// The sides of a mesh's elements that have no neighbour, which may still be inside another part.
pub(crate) struct Surface<'a> {
    mesh: &'a Mesh,
    /// An element, and the number of its side: 0 is the bottom, then anticlockwise.
    sides: Vec<(usize, usize)>,
    overlaps: &'a Overlaps,
}

/// Where a side meets a vertical line.
struct Crossing {
    height: f64,
    /// Whether the material is below.
    top: bool,
    at: MaterialPoint,
}

impl<'a> Surface<'a> {
    pub fn of(mesh: &'a Mesh, overlaps: &'a Overlaps) -> Self {
        // A side is told apart by the node in its middle, which only a neighbour shares.
        let mut open = BTreeMap::new();
        for (element, e) in mesh.elements.iter().enumerate() {
            for number in 0..4 {
                let middle = e.nodes[number + 4];
                if open.insert(middle, (element, number)).is_some() {
                    open.remove(&middle);
                }
            }
        }
        Self {
            mesh,
            sides: open.into_values().collect(),
            overlaps,
        }
    }

    /// `None` if there is nothing straight above or below.
    pub fn under(&self, load: &TestLoad) -> Option<Footing> {
        let Point { x, y } = load.position;
        // Exactly at its right end, a member has already stopped.
        let (height, middle) =
            (self.nearest_top(x, y)).or_else(|| self.nearest_top(x - SAME, y))?;
        let spread = (0..SPREAD)
            .filter_map(|i| {
                let aside = ((i as f64 + 0.5) / SPREAD as f64 - 0.5) * FOOTPRINT;
                let (found, at) = self.nearest_top(x + aside, height)?;
                // Steeper than this is a step down to something else.
                ((found - height).abs() <= FOOTPRINT).then_some(at)
            })
            .collect::<Vec<_>>();
        let spread = if spread.is_empty() {
            vec![middle]
        } else {
            spread
        };
        Some(Footing { middle, spread })
    }

    /// The open surface at `x` that faces up and is nearest to a height. What passes it does not
    /// cover it.
    fn nearest_top(&self, x: f64, height: f64) -> Option<(f64, MaterialPoint)> {
        let mut crossings: Vec<Crossing> = (self.sides.iter())
            .flat_map(|&(element, number)| self.cross(element, number, x))
            .collect();
        // From the top down.
        crossings.sort_by(|a, b| b.height.total_cmp(&a.height));
        // Where one part ends just as another begins, no gap opens between them.
        for i in 1..crossings.len() {
            let (above, below) = (&crossings[i - 1], &crossings[i]);
            if !above.top && below.top && above.height - below.height < SAME {
                crossings.swap(i - 1, i);
            }
        }
        let mut descent = self.overlaps.descend();
        let mut best: Option<(f64, MaterialPoint)> = None;
        for crossing in crossings {
            if !crossing.top {
                descent.leave(crossing.at.element);
                continue;
            }
            let nearer =
                best.is_none_or(|(b, _)| (crossing.height - height).abs() < (b - height).abs());
            let covered = descent.enter(crossing.at.element, [x, crossing.height]);
            if !covered && nearer {
                best = Some((crossing.height, crossing.at));
            }
        }
        best
    }

    /// A side that bulges sideways can meet the line twice.
    fn cross(&self, element: usize, number: usize, x: f64) -> impl Iterator<Item = Crossing> {
        let nodes = self.mesh.elements[element].nodes;
        let [a, m, b] =
            [number, number + 4, (number + 1) % 4].map(|corner| self.mesh.nodes[nodes[corner]]);
        // Close enough as two straight halves, because a side is short next to its bend.
        [(a, m, -1.0), (m, b, 0.0)]
            .into_iter()
            // Each half has only its left end, so that neighbours do not both count.
            .filter(move |(from, to, _)| (from[0].min(to[0])..from[0].max(to[0])).contains(&x))
            .map(move |(from, to, start)| {
                let share = (x - from[0]) / (to[0] - from[0]);
                let along = start + share;
                let local = match number {
                    0 => [along, -1.0],
                    1 => [1.0, along],
                    2 => [-along, 1.0],
                    _ => [-1.0, -along],
                };
                Crossing {
                    height: from[1] + share * (to[1] - from[1]),
                    // Going round an element anticlockwise, the material is on the left.
                    top: to[0] < from[0],
                    at: MaterialPoint { element, local },
                }
            })
    }
}

#[cfg(test)]
mod tests {
    use std::f64::consts::PI;

    use bh_fea::Vec2;

    use super::*;

    /// Loose shapes, from functions of (along, across).
    fn mesh(shapes: &[&dyn Fn(f64, f64) -> Vec2]) -> Mesh {
        let mut mesh = Mesh::default();
        for shape in shapes {
            mesh.append(&Mesh::mapped(8, 2, 0, shape));
        }
        mesh
    }

    fn footing(mesh: &Mesh, x: f64, y: f64) -> Option<(Vec2, Vec<Vec2>)> {
        let load = TestLoad {
            position: Point { x, y },
            mass: 1.0,
        };
        let place = |at: MaterialPoint| mesh.position(at.element, at.local);
        (Surface::of(mesh, &Overlaps::default()).under(&load))
            .map(|f| (place(f.middle), f.spread.into_iter().map(place).collect()))
    }

    fn stands_at(mesh: &Mesh, x: f64, y: f64) -> Option<f64> {
        footing(mesh, x, y).map(|(at, _)| {
            assert!((at[0] - x).abs() < 1e-9);
            at[1]
        })
    }

    #[test]
    fn stands_on_the_nearest_top_and_never_on_an_underside() {
        let deck = |s: f64, t: f64| [10.0 * s, t];
        let roof = |s: f64, t: f64| [10.0 * s, 6.0 + t];
        let mesh = mesh(&[&deck, &roof]);
        for (y, height) in [(-9.0, 1.0), (0.1, 1.0), (3.9, 1.0), (4.1, 7.0), (20.0, 7.0)] {
            assert!((stands_at(&mesh, 3.3, y).unwrap() - height).abs() < 1e-9);
        }
        assert_eq!(stands_at(&mesh, 10.5, 0.0), None);
    }

    #[test]
    fn finds_the_top_whichever_way_a_shape_is_drawn() {
        let forth = |s: f64, t: f64| [10.0 * s, 2.0 * s + t];
        let back = |s: f64, t: f64| [10.0 - 10.0 * s, 2.0 - 2.0 * s - t + 1.0];
        for shape in [&forth as &dyn Fn(f64, f64) -> Vec2, &back] {
            assert!((stands_at(&mesh(&[shape]), 4.0, 0.0).unwrap() - 1.8).abs() < 1e-9);
        }
    }

    #[test]
    fn ignores_a_top_that_is_inside_something_else() {
        let deck = |s: f64, t: f64| [10.0 * s, t];
        // A post that ends in the middle of the deck, which is nearest to the press.
        let post = |s: f64, t: f64| [5.5 - t, 4.5 * s - 4.0];
        let both = mesh(&[&deck, &post]);
        assert!((stands_at(&both, 5.2, 0.5).unwrap() - 1.0).abs() < 1e-9);
        // A slab lying on another, where one ends just as the other begins.
        let slab = |s: f64, t: f64| [10.0 * s, 1.0 + t];
        let stacked = mesh(&[&deck, &slab]);
        assert!((stands_at(&stacked, 5.2, 0.9).unwrap() - 2.0).abs() < 1e-9);
    }

    #[test]
    fn spreads_over_what_is_there() {
        let deck = |s: f64, t: f64| [10.0 * s, t];
        let mesh = mesh(&[&deck]);
        let (_, middle) = footing(&mesh, 5.0, 1.0).unwrap();
        assert_eq!(middle.len(), SPREAD);
        assert!((middle.iter().map(|p| p[0]).sum::<f64>() / SPREAD as f64 - 5.0).abs() < 1e-9);
        let (_, edge) = footing(&mesh, 9.9, 1.0).unwrap();
        assert!((1..SPREAD).contains(&edge.len()));
        assert!(edge.iter().all(|p| p[0] <= 10.0));
    }

    #[test]
    fn stands_on_a_deck_right_beside_a_curve_that_bulges_over_it() {
        let deck = |s: f64, t: f64| [20.0 * s, t];
        // A bow over the deck that is furthest left in the middle of its fifth element's side.
        let bow = |s: f64, t: f64| {
            let angle = PI + 2.2 * (s - 4.5 / 8.0);
            let radius = 6.0 - 2.0 * t;
            [12.0 + radius * angle.cos(), 9.0 + radius * angle.sin()]
        };
        let mesh = mesh(&[&deck, &bow]);
        for i in 0..4000 {
            let x = 4.0 + f64::from(i) * 0.001 + 0.0003;
            let height = stands_at(&mesh, x, 0.9).unwrap();
            assert!((height - 1.0).abs() < 1e-9, "{height} at {x}");
        }
    }

    #[test]
    fn stands_at_both_ends_of_a_deck() {
        let mesh = mesh(&[&|s: f64, t: f64| [10.0 * s, t]]);
        for x in [0.0, 10.0] {
            let (at, _) = footing(&mesh, x, 0.0).unwrap();
            assert!((at[0] - x).abs() < 1e-5 && (at[1] - 1.0).abs() < 1e-9);
        }
    }
}
