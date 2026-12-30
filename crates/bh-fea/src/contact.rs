//! Parts that push each other away along a line, and otherwise do not notice each other.
//!
//! Nothing searches for collisions. Which points rest against which line is given, so a step only
//! has to follow each point along its own line. `docs/tech/analysis.md` explains the method.

use crate::element::{Side, curved_side};
use crate::{FeaError, MaterialPoint, Mesh, Model, Stiffness, Tie, Vec2};

/// Points of one part that rest against a line on another. They push each other apart, but never
/// pull or rub. A point past an end of the line is free until it comes back.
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

/// Sunk in by more than this share of a side, a point has come round to the back of something that
/// broke, and is not pressing on it.
const DEEPEST: f64 = 0.5;
/// How far past an end of a line still counts as on it, in local coordinates.
const ROUNDING: f64 = 1e-7;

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

    /// Follows a point from where it was near to where it is nearest now. `None` past an end.
    fn find(
        &self,
        mesh: &Mesh,
        displacements: &[Vec2],
        point: MaterialPoint,
        from: Place,
    ) -> Option<Touch> {
        let place_of = |at: MaterialPoint| {
            let (built, moved) = (
                mesh.position(at.element, at.local),
                mesh.value_at(displacements, at),
            );
            [built[0] + moved[0], built[1] + moved[1]]
        };
        let target = place_of(point);
        let count = self.line.len();
        let mut place = from;
        // The side before, and whether the point is outside of it.
        let mut before: Option<(usize, bool)> = None;
        for _ in 0..2 * count + 2 {
            let (element, side) = self.line[place.side];
            let nodes = curved_side(side)
                .map(|n| mesh.elements[element].nodes[n])
                .map(|n| [0, 1].map(|c| mesh.nodes[n][c] + displacements[n][c]));
            let (along, tangent, apart) = nearest(nodes, target, place.along);
            let next = if along > 1.0 + ROUNDING {
                let after = place.side + 1;
                (after < count || self.is_closed).then_some((after % count, -1.0))
            } else if along < -1.0 - ROUNDING {
                (place.side > 0 || self.is_closed)
                    .then_some(((place.side + count - 1) % count, 1.0))
            } else {
                Some((place.side, along))
            };
            // Past the end of the line.
            let (next, start) = next?;
            let stays = next == place.side && along.abs() <= 1.0 + ROUNDING;
            let length = tangent[0].hypot(tangent[1]);
            let normal = [tangent[1] / length, -tangent[0] / length];
            let gap = apart[0] * normal[0] + apart[1] * normal[1];
            // In the notch or on the point where two sides meet, each sends it to the other.
            let turned_back = before.filter(|&(side, _)| side == next && !stays);
            if stays || turned_back.is_some() {
                // Beyond a sharp point, it can be behind the line that goes on from one side.
                let is_outside = gap > 0.0 || turned_back.is_some_and(|(_, outside)| outside);
                let gap = if turned_back.is_some() && is_outside {
                    apart[0].hypot(apart[1])
                } else {
                    gap
                };
                let along = along.clamp(-1.0, 1.0);
                return Some(Touch {
                    place: Place { along, ..place },
                    point,
                    on: MaterialPoint {
                        element,
                        local: side.anticlockwise(along),
                    },
                    normal,
                    gap,
                })
                // `tangent` is for half a side.
                .filter(|touch| touch.gap > -DEEPEST * 2.0 * length);
            }
            before = Some((place.side, gap > 0.0));
            place = Place {
                side: next,
                along: start,
            };
        }
        None
    }
}

/// The place on a side nearest to a point, which can be past its ends, with the direction of the
/// side there and the way from there to the point. Starts from a guess.
fn nearest([a, m, b]: [Vec2; 3], target: Vec2, guess: f64) -> (f64, Vec2, Vec2) {
    let mut s = guess;
    let mut found = ([0.0; 2], [0.0; 2]);
    for _ in 0..20 {
        let (tangent, apart): (Vec2, Vec2) = {
            let at = |c: usize| {
                let (slope, bend) = ((b[c] - a[c]) / 2.0, (a[c] + b[c]) / 2.0 - m[c]);
                (m[c] + s * (slope + s * bend), slope + 2.0 * s * bend)
            };
            let (x, y) = (at(0), at(1));
            ([x.1, y.1], [target[0] - x.0, target[1] - y.0])
        };
        found = (tangent, apart);
        let step = (tangent[0] * apart[0] + tangent[1] * apart[1])
            / (tangent[0] * tangent[0] + tangent[1] * tangent[1]);
        // Further out the side's curve would mislead, and a neighbour takes over anyway.
        let next = (s + step).clamp(-1.5, 1.5);
        let done = (next - s).abs() < 1e-12;
        s = next;
        if done {
            break;
        }
    }
    (s, found.0, found.1)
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
                    let (along, ..) = nearest(nodes.map(|n| model.mesh.nodes[n]), target, 0.0);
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
                    place: touch.map_or(start, |t| t.place),
                    built: touch.map_or(0.0, |t| t.gap),
                });
            }
        }
        all
    }

    /// `None` past an end of the line.
    pub fn touch(&self, model: &Model, displacements: &[Vec2]) -> Option<Touch> {
        let contact = &model.contacts[self.contact];
        let point = contact.points[self.point];
        let mut touch = contact.find(&model.mesh, displacements, point, self.place)?;
        touch.gap -= self.built;
        Some(touch)
    }

    pub fn stiffness(&self, model: &Model) -> f64 {
        model.contacts[self.contact].stiffness
    }

    /// The force between the two parts, if they touch.
    pub fn push(&self, model: &Model, displacements: &[Vec2]) -> Option<Push> {
        let touch = self.touch(model, displacements)?;
        (touch.gap < 0.0).then(|| Push {
            at: [touch.point, touch.on],
            force: touch.normal.map(|n| -touch.gap * self.stiffness(model) * n),
        })
    }

    /// `None` past an end of the line.
    pub fn rest(&self, model: &Model, displacements: &[Vec2]) -> Option<Rest> {
        let Touch {
            point, on, normal, ..
        } = self.touch(model, displacements)?;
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
            let (found, _, apart) = nearest(side, target, 0.0);
            assert!((found - s).abs() < 1e-6, "{found} is not {s}");
            assert!((apart[0].hypot(apart[1]) - 0.1).abs() < 1e-6);
        }
    }
}
