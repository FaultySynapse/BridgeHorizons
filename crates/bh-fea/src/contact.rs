//! Parts that push each other away along a line, and otherwise do not notice each other.
//!
//! Nothing searches for collisions. Which points rest against which line is given, so a step only
//! has to follow each point along its own line. `docs/tech/analysis.md` explains the method.

use std::cmp::Ordering;

use crate::element::{Side, curved_side};
use crate::{FeaError, MaterialPoint, Mesh, Model, Stiffness, Tie, Vec2, length};

/// Points of one part that rest against a line on another. They push each other apart, but never
/// pull or rub. A point past an end of the line is free until it comes back. A crack ends the line too.
#[derive(Debug, Clone, PartialEq)]
pub struct Contact {
    /// Each touches the line as built, however large a gap the meshes leave there.
    pub points: Vec<MaterialPoint>,
    /// Sides of elements, by element. Each starts where the last one ended, with its element on the
    /// left. So they run anticlockwise around the part.
    pub line: Vec<(usize, Side)>,
    /// Whether the last side ends where the first starts.
    pub is_closed: bool,
    /// N/m, for each point. The points sink in by the force over this.
    pub stiffness: f64,
}

/// A place on the line of a contact.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Place {
    /// Index into the line.
    side: usize,
    /// From -1 to 1 along it.
    along: f64,
}

/// What follows one point of a contact.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Follower {
    /// Which of the model's contacts it belongs to, and which of its points it is.
    pub contact: usize,
    pub point: usize,
    /// Where it was last nearest to, to look from there.
    pub place: Place,
    /// The distance as built, which counts as none.
    built: f64,
}

/// How a point stands against its line.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Touch {
    pub place: Place,
    pub point: MaterialPoint,
    /// The nearest place on the line.
    pub on: MaterialPoint,
    /// Unit vector from the line to the outside of its part.
    pub normal: Vec2,
    /// Metres. Negative if the point has sunk in.
    pub gap: f64,
    /// `None` at a corner.
    turning: Option<Turning>,
}

/// How the direction of a push turns when the point slides or the line moves.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Turning {
    side: Side,
    along: f64,
    /// How the place on the line moves along it for each unit of `along`, and how much that bends
    /// towards the normal.
    tangent: Vec2,
    bend: f64,
}

/// What a push adds to the stiffness between the 16 nodes of [`tie_weights`], x and y in turn, by
/// turning as they move: the push times `slides * turns + turns * slides + bend * slides * slides`.
///
/// See Wriggers, "Computational Contact Mechanics", on the second variation of the gap.
pub(crate) struct TurningPush {
    pub slides: [f64; 32],
    pub turns: [f64; 32],
    pub bend: f64,
}

impl Touch {
    /// A pull if they are apart.
    pub fn push(&self, stiffness: f64) -> Push {
        Push {
            at: [self.point, self.on],
            force: self.normal.map(|n| -self.gap * stiffness * n),
        }
    }

    /// `weights` are those of [`tie_weights`] from the point to the line.
    pub fn turning_push(&self, weights: &[(usize, f64); 16]) -> Option<TurningPush> {
        let Turning {
            side,
            along,
            tangent,
            bend,
        } = self.turning?;
        let square = tangent[0] * tangent[0] + tangent[1] * tangent[1];
        let slides = std::array::from_fn(|i| weights[i / 2].1 * tangent[i % 2] / square);
        let mut turns = [0.0; 32];
        let slopes = [along - 0.5, -2.0 * along, along + 0.5];
        for (node, slope) in curved_side(side).into_iter().zip(slopes) {
            for c in 0..2 {
                turns[2 * (8 + node) + c] = slope * self.normal[c];
            }
        }
        Some(TurningPush {
            slides,
            turns,
            bend,
        })
    }
}

/// How a point rests on its line while the parts hardly move.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Rest {
    /// Pushes as the contact does, but also pulls.
    pub tie: Tie,
    /// As in [`Touch`].
    pub normal: Vec2,
    pub stiffness: f64,
}

/// The force between two parts that touch.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Push {
    /// On the part with the points, and on the one with the line.
    pub at: [MaterialPoint; 2],
    /// Newtons on the first. The second gets the opposite.
    pub force: Vec2,
}

/// Sunk in by more than this many times the length of a side, a point has come round to the back of something that
/// broke, and is not pressing on it.
const DEEPEST: f64 = 0.5;
/// How far past an end of a line still counts as on it, in local coordinates.
const ROUNDING: f64 = 1e-7;
/// The sine of the angle between two sides from which they make a notch.
const NOTCH: f64 = 0.05;

impl Contact {
    pub(crate) fn validate(&self, model: &Model) -> Result<(), FeaError> {
        if !(self.stiffness.is_finite() && self.stiffness > 0.0) {
            return Err(FeaError::InvalidNumber);
        }
        for &point in &self.points {
            model.check_point(point)?;
        }
        let count = model.mesh.elements.len();
        if self.line.is_empty() || self.line.iter().any(|&(element, _)| element >= count) {
            return Err(FeaError::MissingReference);
        }
        Ok(())
    }

    /// Follows a point from where it was near to where it is nearest now. `None` past an end. In a
    /// notch, the second is on its other side.
    fn find(
        &self,
        mesh: &Mesh,
        displacements: &[Vec2],
        point: MaterialPoint,
        from: Place,
    ) -> Option<(Touch, Option<Touch>)> {
        let target = {
            let built = mesh.position(point.element, point.local);
            let moved = mesh.value_at(displacements, point);
            [built[0] + moved[0], built[1] + moved[1]]
        };
        let count = self.line.len();
        // The line ends where a crack runs into it.
        let goes_on = |&(from, to): &(usize, usize)| {
            let end = |side: usize, which: usize| {
                let (element, s) = self.line[side];
                mesh.elements[element].nodes[curved_side(s)[which]]
            };
            end(from, 2) == end(to, 0)
        };
        let after = |side: usize| {
            let is_there = side + 1 < count || self.is_closed;
            let next = is_there.then(|| (side, (side + 1) % count));
            next.filter(goes_on).map(|(_, next)| next)
        };
        let before = |side: usize| {
            let is_there = side > 0 || self.is_closed;
            let last = is_there.then(|| ((side + count - 1) % count, side));
            last.filter(goes_on).map(|(last, _)| last)
        };
        let see = |side: usize, guess: f64| {
            let (element, s) = self.line[side];
            let nodes = curved_side(s)
                .map(|n| mesh.elements[element].nodes[n])
                .map(|n| [0, 1].map(|c| mesh.nodes[n][c] + displacements[n][c]));
            Seen::new(nodes, target, guess)
        };
        let mut side = from.side;
        let mut seen = see(side, from.along);
        let mut came_from = None;
        for _ in 0..2 * count + 2 {
            let (next, start) = match seen.past {
                Ordering::Greater => (after(side)?, -1.0),
                Ordering::Less => (before(side)?, 1.0),
                Ordering::Equal => break,
            };
            let other = see(next, start);
            if came_from == Some(next) {
                // Each of the two sends it to the other. Either it is out beyond a sharp corner, or
                // in the material behind a notch.
                if seen.gap > 0.0 || other.gap > 0.0 {
                    seen.round_the_corner();
                }
                break;
            }
            came_from = Some(side);
            (side, seen) = (next, other);
        }
        // In a notch, both of its sides are there, and a point can rest on the two at once.
        let mut other = None;
        for (next, start, outward) in [
            (after(side), -1.0, Ordering::Less),
            (before(side), 1.0, Ordering::Greater),
        ] {
            let Some(next) = next.filter(|&next| next != side) else {
                continue;
            };
            let near = see(next, start);
            let turn = match outward {
                Ordering::Less => cross(seen.normal, near.normal),
                _ => cross(near.normal, seen.normal),
            };
            let is_there = near.past == Ordering::Equal || near.past == outward;
            let is_closer = |other: &(usize, Seen)| near.gap < other.1.gap;
            if turn < -NOTCH && is_there && other.as_ref().is_none_or(is_closer) {
                other = Some((next, near));
            }
        }
        let touch = |(side, seen): (usize, Seen)| {
            let (element, s) = self.line[side];
            let along = seen.along;
            (seen.gap > -DEEPEST * seen.length).then(|| Touch {
                place: Place { side, along },
                point,
                on: MaterialPoint {
                    element,
                    local: s.anticlockwise(along),
                },
                normal: seen.normal,
                gap: seen.gap,
                turning: seen.turning.map(|(tangent, bend)| Turning {
                    side: s,
                    along,
                    tangent,
                    bend,
                }),
            })
        };
        Some((touch((side, seen))?, other.and_then(touch)))
    }
}

fn cross(a: Vec2, b: Vec2) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

/// A point seen from one side of an element.
struct Seen {
    /// The nearest place on the side, in local coordinates.
    along: f64,
    /// Whether the point is past the start or the end of the side.
    past: Ordering,
    /// From the nearest place to the point.
    apart: Vec2,
    normal: Vec2,
    /// Along the normal. Negative inside.
    gap: f64,
    length: f64,
    /// As in [`Turning`].
    turning: Option<(Vec2, f64)>,
}

impl Seen {
    fn new(nodes: [Vec2; 3], target: Vec2, guess: f64) -> Self {
        let far = nearest(nodes, target, guess);
        let along = far.clamp(-1.0, 1.0);
        let (at, tangent) = on_side(nodes, along);
        let half = length(tangent);
        let normal = [tangent[1] / half, -tangent[0] / half];
        let apart = [target[0] - at[0], target[1] - at[1]];
        let [a, m, b] = nodes;
        let bend = (0..2).map(|c| (a[c] + b[c] - 2.0 * m[c]) * normal[c]).sum();
        Self {
            along,
            past: if far.abs() <= 1.0 + ROUNDING {
                Ordering::Equal
            } else {
                far.total_cmp(&0.0)
            },
            apart,
            normal,
            gap: apart[0] * normal[0] + apart[1] * normal[1],
            length: 2.0 * half,
            turning: Some((tangent, bend)),
        }
    }

    /// Measures from the end of the side itself, for a point that is out beyond a corner.
    fn round_the_corner(&mut self) {
        let distance = length(self.apart);
        if distance > 0.0 {
            self.normal = self.apart.map(|c| c / distance);
        }
        self.gap = distance;
        self.turning = None;
    }
}

/// The place on a side with these nodes, and how it goes on from there.
fn on_side([a, m, b]: [Vec2; 3], s: f64) -> (Vec2, Vec2) {
    let at = |c: usize| {
        let (slope, bend) = ((b[c] - a[c]) / 2.0, (a[c] + b[c]) / 2.0 - m[c]);
        (m[c] + s * (slope + s * bend), slope + 2.0 * s * bend)
    };
    let (x, y) = (at(0), at(1));
    ([x.0, y.0], [x.1, y.1])
}

/// The place on a side nearest to a point, in local coordinates. It can be past its ends. Starts
/// from a guess.
fn nearest(nodes: [Vec2; 3], target: Vec2, guess: f64) -> f64 {
    let mut s = guess;
    for _ in 0..20 {
        let (at, tangent) = on_side(nodes, s);
        let step = (tangent[0] * (target[0] - at[0]) + tangent[1] * (target[1] - at[1]))
            / (tangent[0] * tangent[0] + tangent[1] * tangent[1]);
        // Further out the side's curve would mislead, and a neighbour takes over anyway.
        let next = (s + step).clamp(-1.5, 1.5);
        let done = (next - s).abs() < 1e-12;
        s = next;
        if done {
            break;
        }
    }
    s
}

impl Follower {
    /// One for each point of each contact, where it is as built. Points not on their line start
    /// from its nearer end.
    pub fn all(model: &Model) -> Vec<Self> {
        let still = vec![[0.0; 2]; model.mesh.nodes.len()];
        let mut all = Vec::new();
        for (contact, c) in model.contacts.iter().enumerate() {
            for (point, &at) in c.points.iter().enumerate() {
                let target = model.mesh.position(at.element, at.local);
                let distance = |side: usize| {
                    let (element, side) = c.line[side];
                    let nodes = curved_side(side).map(|n| model.mesh.elements[element].nodes[n]);
                    let along = nearest(nodes.map(|n| model.mesh.nodes[n]), target, 0.0);
                    let at = side.anticlockwise(along.clamp(-1.0, 1.0));
                    let [x, y] = model.mesh.position(element, at);
                    (x - target[0]).hypot(y - target[1])
                };
                let side = (0..c.line.len())
                    .min_by(|&i, &j| distance(i).total_cmp(&distance(j)))
                    .expect("a line has sides");
                let start = Place { side, along: 0.0 };
                let touch = c.find(&model.mesh, &still, at, start);
                all.push(Self {
                    contact,
                    point,
                    place: touch.map_or(start, |(touch, _)| touch.place),
                    built: touch.map_or(0.0, |(touch, _)| touch.gap),
                });
            }
        }
        all
    }

    /// Where the point is on the line. None past an end of it, and two in a notch.
    pub fn touches(
        &self,
        model: &Model,
        displacements: &[Vec2],
    ) -> impl Iterator<Item = Touch> + use<> {
        let contact = &model.contacts[self.contact];
        let point = contact.points[self.point];
        let built = self.built;
        let found = contact.find(&model.mesh, displacements, point, self.place);
        let both = found.map_or([None, None], |(first, second)| [Some(first), second]);
        (both.into_iter().flatten()).map(move |touch| Touch {
            gap: touch.gap - built,
            ..touch
        })
    }

    /// Of what the line goes along, the elements before and after the place where the point is.
    pub fn next_elements(
        &self,
        model: &Model,
        displacements: &[Vec2],
    ) -> impl Iterator<Item = usize> + use<> {
        let Contact {
            line, is_closed, ..
        } = &model.contacts[self.contact];
        let side = (self.touches(model, displacements).next())
            .map_or(self.place.side, |touch| touch.place.side);
        let (count, is_closed) = (line.len(), *is_closed);
        let after = (side + 1 < count || is_closed).then(|| line[(side + 1) % count].0);
        let before = (side > 0 || is_closed).then(|| line[(side + count - 1) % count].0);
        [before, after].into_iter().flatten()
    }

    pub fn stiffness(&self, model: &Model) -> f64 {
        model.contacts[self.contact].stiffness
    }

    /// The forces between the two parts, where they touch.
    pub fn pushes(
        &self,
        model: &Model,
        displacements: &[Vec2],
    ) -> impl Iterator<Item = Push> + use<> {
        let stiffness = self.stiffness(model);
        (self.touches(model, displacements))
            .filter(|touch| touch.gap < 0.0)
            .map(move |touch| touch.push(stiffness))
    }

    /// `None` past an end of the line.
    pub fn rest(&self, model: &Model, displacements: &[Vec2]) -> Option<Rest> {
        let Touch {
            point, on, normal, ..
        } = self.touches(model, displacements).next()?;
        let stiffness = self.stiffness(model);
        Some(Rest {
            tie: Tie {
                a: point,
                b: on,
                stiffness: Stiffness::along(normal, stiffness),
            },
            normal,
            stiffness,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_nearest_place_on_a_bent_side() {
        let side = [[-1.0, 0.0], [0.0, 0.5], [1.0, 0.0]];
        let on = |s: f64| [s, 0.5 - 0.5 * s * s];
        for s in [-0.9, 0.0, 0.4] {
            let [x, y] = on(s);
            let length = 1f64.hypot(s);
            // A little way out, square to the side.
            let target = [x + 0.1 * s / length, y + 0.1 / length];
            let seen = Seen::new(side, target, 0.0);
            assert!((seen.along - s).abs() < 1e-6, "{} is not {s}", seen.along);
            assert!((seen.gap.abs() - 0.1).abs() < 1e-6);
        }
    }

    #[test]
    fn looks_ahead_to_both_neighbours_but_not_past_an_end() {
        let mut mesh = Mesh::mapped(3, 1, 0, |s, t| [3.0 * s, t - 1.0]);
        let (_, above) = mesh.append(&Mesh::mapped(1, 1, 0, |s, t| [s, t]));
        let next_at = |x: f64, is_closed: bool| {
            let mut mesh = mesh.clone();
            for node in mesh.elements[above].nodes {
                mesh.nodes[node][0] += x;
            }
            let model = Model {
                mesh,
                contacts: vec![Contact {
                    points: vec![MaterialPoint {
                        element: above,
                        local: [0.0, -1.0],
                    }],
                    line: (0..3).rev().map(|element| (element, Side::Top)).collect(),
                    is_closed,
                    stiffness: 1.0,
                }],
                ..Model::default()
            };
            let still = vec![[0.0; 2]; model.mesh.nodes.len()];
            let [follower] = Follower::all(&model)[..] else {
                panic!("one point")
            };
            let mut next: Vec<usize> = follower.next_elements(&model, &still).collect();
            next.sort_unstable();
            next
        };
        assert_eq!(next_at(1.0, false), [0, 2]);
        assert_eq!(next_at(0.0, false), [1]);
        assert_eq!(next_at(2.0, false), [1]);
        assert_eq!(next_at(0.0, true), [1, 2]);
    }
}
