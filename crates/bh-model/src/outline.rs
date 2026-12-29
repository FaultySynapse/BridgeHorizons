//! Turns a centreline and heights into edges, as one closed outline or as strips to mesh.

use crate::ModelError;
use crate::curve::Piece;
use crate::geometry::{Point, crosses_itself};
use crate::height::HeightCurve;

/// Longest turn, in radians, drawn as one straight edge (3°).
/// An arc's area then comes out at most 0.05% small.
const MAX_TURN: f64 = std::f64::consts::PI / 60.0;
/// Edges per piece that follow a changing height.
const HEIGHT_STEPS: usize = 16;
/// Edges per height along a piece that is not straight-sided, when the shape is to be meshed.
/// The kinks between them must be small next to an element.
const STEPS_PER_HEIGHT: f64 = 8.0;
/// Keeps an extremely long and thin member from using up all memory.
const MAX_STEPS: usize = 2000;
/// An outer corner may reach this many half heights from its point before its tip is cut off.
/// Bends sharper than 120° are cut.
const MITRE_LIMIT: f64 = 2.0;
/// Turns this small are rounding, not bends. A cut this small would only repeat a point.
const ROUNDING: f64 = 1e-9;

/// The centreline as short straight steps, one list of points per piece.
pub(crate) struct Centreline {
    pieces: Vec<Vec<Sample>>,
    /// Distance along the centreline at each station.
    pub(crate) distances: Vec<f64>,
}

struct Sample {
    position: Point,
    direction: Point,
    distance: f64,
}

/// A stretch of a member between two of its corners or ends. Both edges run all along it, and
/// their first and last points are shared with the neighbouring strips.
#[derive(Debug, Clone, PartialEq)]
pub struct Strip {
    /// Distance along the centreline at each end.
    pub start: f64,
    pub end: f64,
    pub left: Vec<EdgePoint>,
    pub right: Vec<EdgePoint>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EdgePoint {
    /// Distance along the centreline to where this point is square to it. At a corner this
    /// falls short of the strip's end on the inside, and runs past it on the outside.
    pub along: f64,
    pub position: Point,
}

impl Centreline {
    /// `min_steps` gives the fewest steps for each piece. Turning may need more.
    pub(crate) fn new(pieces: &[Piece], min_steps: impl Fn(usize) -> usize) -> Self {
        let mut distance = 0.0;
        let mut distances = vec![0.0];
        let sampled = pieces
            .iter()
            .enumerate()
            .map(|(i, piece)| {
                let steps = ((piece.turning() / MAX_TURN).ceil() as usize).max(min_steps(i));
                let mut previous = piece.position(0.0);
                let samples = (0..=steps)
                    .map(|step| {
                        let t = step as f64 / steps as f64;
                        let position = piece.position(t);
                        distance += (position - previous).length();
                        previous = position;
                        Sample {
                            position,
                            direction: piece.direction(t),
                            distance,
                        }
                    })
                    .collect();
                distances.push(distance);
                samples
            })
            .collect();
        Self {
            pieces: sampled,
            distances,
        }
    }

    /// The samples on either side of a station. At an end, both are the same.
    fn around(&self, station: usize) -> (&Sample, &Sample) {
        let before = station
            .checked_sub(1)
            .and_then(|piece| self.pieces[piece].last());
        let after = self.pieces.get(station).and_then(|piece| piece.first());
        match (before.or(after), after.or(before)) {
            (Some(a), Some(b)) => (a, b),
            _ => unreachable!("every station touches a piece"),
        }
    }

    fn bends_at(&self, station: usize) -> bool {
        let (before, after) = self.around(station);
        is_bend(before.direction, after.direction)
    }

    /// Steps needed per piece for the outline to follow these heights.
    pub(crate) fn steps_for(heights: &[f64]) -> usize {
        if changes_linearly(heights) {
            1
        } else {
            HEIGHT_STEPS
        }
    }

    /// Steps needed in piece `i` for a mesh to follow its edges closely.
    pub(crate) fn fine_steps_for(pieces: &[Piece], heights: &[f64], i: usize) -> usize {
        let piece = &pieces[i];
        if piece.turning() < ROUNDING && changes_linearly(heights) {
            return 1;
        }
        let height = heights[i].min(heights[i + 1]);
        ((STEPS_PER_HEIGHT * piece.max_length() / height).ceil() as usize).min(MAX_STEPS)
    }
}

fn changes_linearly(heights: &[f64]) -> bool {
    heights.len() == 2 || heights.windows(2).all(|w| w[0] == w[1])
}

/// Outline with the left edge first, then the right edge back. Ends are cut square.
pub(crate) fn outline(centreline: &Centreline, heights: &[f64]) -> Result<Vec<Point>, ModelError> {
    // Neighbouring strips share a point.
    let join = |strips: Vec<Vec<EdgePoint>>| {
        let mut points: Vec<Point> = strips.concat().iter().map(|p| p.position).collect();
        points.dedup();
        points
    };
    let curve = HeightCurve::new(&centreline.distances, heights);
    let mut outline = join(edge(centreline, heights, &curve, 1.0)?);
    let right = join(edge(centreline, heights, &curve, -1.0)?);
    outline.extend(right.into_iter().rev());
    if !outline.iter().all(|p| p.is_finite()) {
        return Err(ModelError::NonFinitePosition);
    }
    if crosses_itself(&outline) {
        return Err(ModelError::CrossesItself);
    }
    Ok(outline)
}

/// The same shape cut at its corners. Does not check whether it crosses itself.
pub(crate) fn strips(centreline: &Centreline, heights: &[f64]) -> Result<Vec<Strip>, ModelError> {
    let curve = HeightCurve::new(&centreline.distances, heights);
    let left = edge(centreline, heights, &curve, 1.0)?;
    let right = edge(centreline, heights, &curve, -1.0)?;
    let last = heights.len() - 1;
    let cuts: Vec<f64> = (0..=last)
        .filter(|&i| i == 0 || i == last || centreline.bends_at(i))
        .map(|i| centreline.distances[i])
        .collect();
    Ok(cuts
        .windows(2)
        .zip(left.into_iter().zip(right))
        .map(|(cut, (left, right))| Strip {
            start: cut[0],
            end: cut[1],
            left,
            right,
        })
        .collect())
}

/// One edge from start to end, cut at each corner. `side` is 1 for left of the centreline and -1 for right.
fn edge(
    centreline: &Centreline,
    heights: &[f64],
    curve: &HeightCurve,
    side: f64,
) -> Result<Vec<Vec<EdgePoint>>, ModelError> {
    let pieces = &centreline.pieces;
    let corners: Vec<Corner> = (0..heights.len())
        .map(|i| {
            let (a, b) = centreline.around(i);
            Corner::new(
                a.position,
                a.direction,
                b.direction,
                side * heights[i] / 2.0,
            )
        })
        .collect();

    check_room(&corners, &centreline.distances)?;

    // The inside of a bend swallows nearby points. Those just beyond it go too, because they
    // would make tiny edges.
    let swallowed = |distance: f64| {
        (corners.iter().zip(&centreline.distances))
            .any(|(corner, at)| (distance - at).abs() < 1.1 * corner.inset)
    };
    let mut strips = Vec::new();
    let mut strip = corners[0].leaving(centreline.distances[0]);
    for (i, samples) in pieces.iter().enumerate() {
        let offset =
            |s: &Sample| s.position + s.direction.left() * (side * curve.at(i, s.distance) / 2.0);
        for w in samples.windows(2) {
            let forward = w[1].position - w[0].position;
            let folds = (offset(&w[1]) - offset(&w[0])).dot(forward) <= 0.0
                || w[0].direction.dot(w[1].direction) <= 0.0;
            if folds {
                let (start, end) = (centreline.distances[i], centreline.distances[i + 1]);
                let nearer_end = w[0].distance - start > end - w[1].distance;
                return Err(ModelError::BendTooTight {
                    station: i + usize::from(nearer_end),
                });
            }
        }

        let at = centreline.distances[i];
        if corners[i].bends {
            strip.extend(corners[i].arriving(at));
            strips.push(std::mem::replace(&mut strip, corners[i].leaving(at)));
        } else if i > 0 && !swallowed(at) {
            strip.extend(corners[i].leaving(at));
        }
        strip.extend(
            samples[1..samples.len() - 1]
                .iter()
                .filter(|s| !swallowed(s.distance))
                .map(|s| EdgePoint {
                    along: s.distance,
                    position: offset(s),
                }),
        );
    }
    let last = heights.len() - 1;
    strip.extend(corners[last].arriving(centreline.distances[last]));
    strips.push(strip);
    Ok(strips)
}

/// Checks that the insides of neighbouring bends fit between them. Stations on a straight run
/// between two bends do not limit either.
fn check_room(corners: &[Corner], distances: &[f64]) -> Result<(), ModelError> {
    let last = corners.len() - 1;
    let mut previous = 0;
    for i in (1..=last).filter(|&i| i == last || corners[i].bends) {
        let (a, b) = (corners[previous].inset, corners[i].inset);
        if a + b >= distances[i] - distances[previous] {
            let station = if a > b { previous } else { i };
            return Err(ModelError::BendTooTight { station });
        }
        previous = i;
    }
    Ok(())
}

fn is_bend(before: Point, after: Point) -> bool {
    before.cross(after).atan2(before.dot(after)).abs() > ROUNDING
}

/// Where one edge passes a station.
struct Corner {
    at: Point,
    /// Directions of the centreline on either side.
    before: Point,
    after: Point,
    /// One point, or three in line where the tip is cut off, with the cut's middle between.
    points: Vec<Point>,
    /// False where the centreline runs straight on, or curves smoothly, through the station.
    bends: bool,
    /// Length of centreline on either side whose edge is swallowed by the inside of the bend.
    inset: f64,
}

impl Corner {
    /// `offset` is half the height, positive to the left. The corner keeps the full height,
    /// measured square to the centreline, on both sides of the bend.
    fn new(at: Point, before: Point, after: Point, offset: f64) -> Self {
        let turn = before.cross(after).atan2(before.dot(after));
        let (sin, cos) = (turn.abs() / 2.0).sin_cos();
        let along = (before + after).unit().unwrap_or(before.left());
        let outward = along.left() * offset.signum();
        let half = offset.abs();
        let bends = is_bend(before, after);
        let inside = bends && turn * offset > 0.0;
        if inside || cos * MITRE_LIMIT >= 1.0 - ROUNDING {
            return Self {
                at,
                before,
                after,
                points: vec![at + outward * (half / cos)],
                bends,
                inset: if inside { half * sin / cos } else { 0.0 },
            };
        }
        let reach = half * MITRE_LIMIT;
        let tip = at + outward * reach;
        let half_cut = along * ((half - reach * cos) / sin);
        Self {
            at,
            before,
            after,
            points: vec![tip - half_cut, tip, tip + half_cut],
            bends,
            inset: 0.0,
        }
    }

    /// The part of the corner that ends the strip before it.
    fn arriving(&self, distance: f64) -> Vec<EdgePoint> {
        self.points[..=self.points.len() / 2]
            .iter()
            .map(|&p| self.edge_point(p, self.before, distance))
            .collect()
    }

    /// The part of the corner that starts the strip after it.
    fn leaving(&self, distance: f64) -> Vec<EdgePoint> {
        self.points[self.points.len() / 2..]
            .iter()
            .map(|&p| self.edge_point(p, self.after, distance))
            .collect()
    }

    fn edge_point(&self, position: Point, direction: Point, distance: f64) -> EdgePoint {
        EdgePoint {
            along: distance + (position - self.at).dot(direction),
            position,
        }
    }
}
