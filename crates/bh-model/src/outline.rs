//! Turns a centreline and heights into one closed outline.

use crate::ModelError;
use crate::curve::Piece;
use crate::geometry::{Point, crosses_itself};
use crate::height::HeightCurve;

/// Longest turn, in radians, drawn as one straight edge (3°).
/// An arc's area then comes out at most 0.05% small.
const MAX_TURN: f64 = std::f64::consts::PI / 60.0;
/// Edges per piece that follow a changing height.
const HEIGHT_STEPS: usize = 16;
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

impl Centreline {
    pub(crate) fn new(pieces: &[Piece], min_steps: usize) -> Self {
        let mut distance = 0.0;
        let mut distances = vec![0.0];
        let sampled = pieces
            .iter()
            .map(|piece| {
                let steps = ((piece.turning() / MAX_TURN).ceil() as usize).max(min_steps);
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

    /// Steps needed per piece for the outline to follow these heights.
    pub(crate) fn steps_for(heights: &[f64]) -> usize {
        let linear = heights.len() == 2 || heights.windows(2).all(|w| w[0] == w[1]);
        if linear { 1 } else { HEIGHT_STEPS }
    }
}

/// Outline with the left edge first, then the right edge back. Ends are cut square.
pub(crate) fn outline(centreline: &Centreline, heights: &[f64]) -> Result<Vec<Point>, ModelError> {
    let curve = HeightCurve::new(&centreline.distances, heights);
    let mut outline = edge(centreline, heights, &curve, 1.0)?;
    let right = edge(centreline, heights, &curve, -1.0)?;
    outline.extend(right.into_iter().rev());
    if !outline.iter().all(|p| p.is_finite()) {
        return Err(ModelError::NonFinitePosition);
    }
    if crosses_itself(&outline) {
        return Err(ModelError::CrossesItself);
    }
    Ok(outline)
}

/// One edge from start to end. `side` is 1 for left of the centreline and -1 for right.
fn edge(
    centreline: &Centreline,
    heights: &[f64],
    curve: &HeightCurve,
    side: f64,
) -> Result<Vec<Point>, ModelError> {
    let pieces = &centreline.pieces;
    let corners: Vec<Corner> = (0..heights.len())
        .map(|i| {
            let before = i.checked_sub(1).and_then(|b| pieces[b].last());
            let after = pieces.get(i).and_then(|p| p.first());
            let (Some(a), Some(b)) = (before.or(after), after.or(before)) else {
                unreachable!("every station touches a piece")
            };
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
    let mut edge = Vec::new();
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

        if i == 0 || corners[i].bends || !swallowed(centreline.distances[i]) {
            edge.extend(&corners[i].points);
        }
        edge.extend(
            samples[1..samples.len() - 1]
                .iter()
                .filter(|s| !swallowed(s.distance))
                .map(offset),
        );
    }
    edge.extend(&corners[heights.len() - 1].points);
    Ok(edge)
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

/// Where one edge passes a station.
struct Corner {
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
        let bends = turn.abs() > ROUNDING;
        let inside = bends && turn * offset > 0.0;
        if inside || cos * MITRE_LIMIT >= 1.0 - ROUNDING {
            return Self {
                points: vec![at + outward * (half / cos)],
                bends,
                inset: if inside { half * sin / cos } else { 0.0 },
            };
        }
        let reach = half * MITRE_LIMIT;
        let tip = at + outward * reach;
        let half_cut = along * ((half - reach * cos) / sin);
        Self {
            points: vec![tip - half_cut, tip + half_cut],
            bends,
            inset: 0.0,
        }
    }
}
