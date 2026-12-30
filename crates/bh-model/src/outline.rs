//! Turns a centreline and heights into strips to mesh, and into the one solid shape they cover.

use crate::curve::Piece;
use crate::geometry::{
    Point, centroid, crosses_itself, distance_to_ring, inside, polygon_area, union,
};
use crate::height::HeightCurve;
use crate::{ModelError, Placement};

/// Longest turn, in radians, drawn as one straight edge (3°).
/// An arc's area then comes out at most 0.05% small.
const MAX_TURN: f64 = std::f64::consts::PI / 60.0;
/// Edges per piece that follow a changing height.
pub(crate) const HEIGHT_STEPS: usize = 16;
/// Edges per height along a piece that is not straight-sided, when the shape is to be meshed.
/// The kinks between them must be small next to an element.
const STEPS_PER_HEIGHT: f64 = 8.0;
/// Keeps an extremely long and thin member from using up all memory.
const MAX_STEPS: usize = 2000;
/// How often a step may be halved to follow a quick turn. A curve that still turns back on itself
/// within one such step has a point there, not a bend.
const MAX_HALVINGS: u32 = 10;
/// An outer corner may reach this many times as far from its point as the edge is from the line,
/// before its tip is cut off.
/// Bends sharper than 120° are cut.
const MITRE_LIMIT: f64 = 2.0;
/// Turns this small are rounding, not bends. A cut this small would only repeat a point.
const ROUNDING: f64 = 1e-9;
/// Inside a tight curve, an edge stops at this share of the way to the centre of the curve. Going
/// further would fold it, and stopping short leaves it a length that can be meshed.
const NEAREST_TO_CENTRE: f64 = 0.98;
/// Holes smaller than this share of the square of the distance to the furthest edge are filled in.
/// They are left by the gap at the centre of a tight curve.
const SMALLEST_HOLE: f64 = 4e-3;

/// The centreline as short straight steps, one list of points per piece.
pub(crate) struct Centreline {
    pieces: Vec<Vec<Sample>>,
    /// Distance along the centreline at each station.
    pub(crate) distances: Vec<f64>,
}

struct Sample {
    position: Point,
    direction: Point,
    /// One over the radius of the curve here, positive when it turns left.
    curvature: f64,
    distance: f64,
}

impl Sample {
    /// How far the edge is from the centreline, out of the distance it should be.
    fn reach(&self, distance: f64, side: f64) -> f64 {
        let inward = side * self.curvature;
        if inward * distance > NEAREST_TO_CENTRE {
            NEAREST_TO_CENTRE / inward
        } else {
            distance
        }
    }
}

/// A stretch of a member between two of its corners or ends. Both edges run all along it, and
/// neighbours share the line across the member where they meet. The exception is a bend with no room
/// on its inside: there both strips run on to the corner, one over the other.
#[derive(Debug, Clone, PartialEq)]
pub struct Strip {
    /// Distance along the centreline at each end.
    pub start: f64,
    pub end: f64,
    pub left: Vec<EdgePoint>,
    pub right: Vec<EdgePoint>,
}

impl Strip {
    /// Whether the next strip starts exactly where this one ends.
    pub fn meets(&self, next: &Self) -> bool {
        let position = |p: Option<&EdgePoint>| p.map(|p| p.position);
        position(self.left.last()) == position(next.left.first())
            && position(self.right.last()) == position(next.right.first())
    }

    /// Whether any of a member's strips lies over itself or another one.
    pub fn any_lap(strips: &[Self]) -> bool {
        !strips.windows(2).all(|w| w[0].meets(&w[1])) || crosses_itself(&Self::around(strips))
    }

    /// All the left edges, then all the right edges back.
    fn around(strips: &[Self]) -> Vec<Point> {
        let left = strips.iter().flat_map(|s| &s.left);
        let right = strips.iter().rev().flat_map(|s| s.right.iter().rev());
        let mut around: Vec<Point> = left.chain(right).map(|p| p.position).collect();
        around.dedup();
        around
    }

    /// Fills the strip from end to end. Each triangle shares an edge with the next, so they stay
    /// connected even where the strip's own edges cross.
    fn triangles(&self) -> Vec<[Point; 3]> {
        let (left, right) = (&self.left, &self.right);
        let (mut l, mut r) = (0, 0);
        let mut triangles = Vec::with_capacity(left.len() + right.len());
        while l + 1 < left.len() || r + 1 < right.len() {
            let from = [left[l].position, right[r].position];
            // Steps along whichever edge is behind.
            let step_left = match (left.get(l + 1), right.get(r + 1)) {
                (Some(a), Some(b)) => a.along <= b.along,
                (next, _) => next.is_some(),
            };
            let to = if step_left {
                l += 1;
                left[l]
            } else {
                r += 1;
                right[r]
            };
            triangles.push([from[0], from[1], to.position]);
        }
        triangles
    }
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
                let samples = parameters(piece, steps)
                    .into_iter()
                    .map(|t| {
                        let position = piece.position(t);
                        distance += (position - previous).length();
                        previous = position;
                        Sample {
                            position,
                            direction: piece.direction(t),
                            curvature: piece.curvature(t),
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

    /// Every position along the middle of the material, and the height there.
    pub(crate) fn middle_of(
        &self,
        heights: &[f64],
        placement: Placement,
    ) -> Result<Vec<(Point, f64)>, ModelError> {
        let side = placement.offset();
        if side == 0.0 {
            return Ok(self.with_heights(heights));
        }
        let curve = HeightCurve::new(&self.distances, heights);
        let line = Line {
            side,
            share: placement.share(side),
            way: 0.5,
        };
        let strips = edge(self, heights, &curve, line, Folds::Skip)?;
        let cuts = self.cuts();
        let mut points = Vec::new();
        for (ends, strip) in cuts.windows(2).zip(strips) {
            let last = strip.len() - 1;
            points.extend(strip.into_iter().enumerate().map(|(i, point)| {
                let along = match i {
                    0 => ends[0],
                    _ if i == last => ends[1],
                    _ => point.along.clamp(ends[0], ends[1]),
                };
                let next = self.distances.partition_point(|&d| d < along);
                (point.position, curve.at(next.max(1) - 1, along))
            }));
        }
        points.dedup_by_key(|(position, _)| *position);
        Ok(points)
    }

    /// Distances along it of its ends and of every bend between them.
    fn cuts(&self) -> Vec<f64> {
        let last = self.distances.len() - 1;
        (0..=last)
            .filter(|&i| i == 0 || i == last || self.bends_at(i))
            .map(|i| self.distances[i])
            .collect()
    }

    /// Every position along it, and the height there.
    fn with_heights(&self, heights: &[f64]) -> Vec<(Point, f64)> {
        let curve = HeightCurve::new(&self.distances, heights);
        let mut points: Vec<(Point, f64)> = (self.pieces.iter().enumerate())
            .flat_map(|(i, piece)| piece.iter().map(move |s| (i, s)))
            .map(|(i, s)| (s.position, curve.at(i, s.distance)))
            .collect();
        points.dedup_by_key(|(position, _)| *position);
        points
    }

    /// The place halfway along each piece, and the height there. On a curve it is the nearest
    /// sample to that.
    pub(crate) fn middles(&self, heights: &[f64]) -> Vec<(Point, f64)> {
        let curve = HeightCurve::new(&self.distances, heights);
        (self
            .pieces
            .iter()
            .zip(self.distances.windows(2))
            .enumerate())
        .filter_map(|(i, (piece, ends))| {
            let half = (ends[0] + ends[1]) / 2.0;
            let off = |s: &&Sample| (s.distance - half).abs();
            let middle = (piece.iter()).min_by(|a, b| off(a).total_cmp(&off(b)))?;
            Some((middle.position, curve.at(i, middle.distance)))
        })
        .collect()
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

/// Where to sample a piece: `steps` even steps, halved wherever the curve turns quickly.
fn parameters(piece: &Piece, steps: usize) -> Vec<f64> {
    let mut parameters = vec![0.0];
    let mut pending: Vec<(f64, u32)> = (1..=steps)
        .rev()
        .map(|step| (step as f64 / steps as f64, 0))
        .collect();
    while let Some(&(to, halvings)) = pending.last() {
        let from = parameters[parameters.len() - 1];
        let turn = piece.direction(from).angle_to(piece.direction(to));
        if turn > 1.5 * MAX_TURN && halvings < MAX_HALVINGS {
            pending.pop();
            pending.push((to, halvings + 1));
            pending.push(((from + to) / 2.0, halvings + 1));
        } else {
            parameters.push(to);
            pending.pop();
        }
    }
    parameters
}

fn changes_linearly(heights: &[f64]) -> bool {
    heights.len() == 2 || heights.windows(2).all(|w| w[0] == w[1])
}

/// A solid shape, such as a member's. Where a member runs over itself, the material is there once.
#[derive(Debug, Clone, PartialEq)]
pub struct Outline {
    /// Closed, and never crosses itself.
    pub boundary: Vec<Point>,
    /// Closed and inside the boundary, such as the middle of a loop.
    pub holes: Vec<Vec<Point>>,
}

impl Outline {
    /// A circle as a polygon with many corners. Its area falls short by 0.2%.
    pub(crate) fn circle(centre: Point, radius: f64) -> Result<Self, ModelError> {
        const CORNERS: usize = 64;
        let corner = |i: usize| {
            // Clockwise, like the outline of a member.
            let (sin, cos) = (-(i as f64) * std::f64::consts::TAU / CORNERS as f64).sin_cos();
            centre + Point { x: cos, y: sin } * radius
        };
        let boundary: Vec<Point> = (0..CORNERS).map(corner).collect();
        if !boundary.iter().all(|p| p.is_finite()) {
            return Err(ModelError::NonFinitePosition);
        }
        Ok(Self {
            boundary,
            holes: Vec::new(),
        })
    }

    pub(crate) fn area(&self) -> f64 {
        let holes: f64 = self.holes.iter().map(|h| polygon_area(h)).sum();
        polygon_area(&self.boundary) - holes
    }

    /// The boundary comes first.
    pub(crate) fn from_rings(mut rings: Vec<Vec<Point>>) -> Self {
        Self {
            boundary: rings.remove(0),
            holes: rings,
        }
    }

    /// The boundary, then the holes.
    pub(crate) fn rings(&self) -> impl Iterator<Item = &[Point]> + Clone {
        std::iter::once(&self.boundary)
            .chain(&self.holes)
            .map(Vec::as_slice)
    }

    pub fn contains(&self, point: Point) -> bool {
        // Inside a hole is inside two rings.
        self.rings().filter(|ring| inside(ring, point)).count() % 2 == 1
    }

    /// How far a point is from the shape, or zero inside it.
    pub fn distance_to(&self, point: Point) -> f64 {
        if self.contains(point) {
            return 0.0;
        }
        (self.rings())
            .map(|ring| distance_to_ring(ring, point))
            .fold(f64::INFINITY, f64::min)
    }

    /// Opposite corners of the smallest upright box around it.
    pub fn bounds(&self) -> (Point, Point) {
        let corner = |pick: fn(f64, f64) -> f64| {
            (self.boundary.iter()).fold(self.boundary[0], |c, p| Point {
                x: pick(c.x, p.x),
                y: pick(c.y, p.y),
            })
        };
        (corner(f64::min), corner(f64::max))
    }

    /// From end to end of the smallest upright box around it.
    pub(crate) fn length(&self) -> f64 {
        let (low, high) = self.bounds();
        (high - low).length()
    }

    /// The middle of its area, which can be outside it.
    pub(crate) fn centroid(&self) -> Point {
        centroid(self.rings())
    }
}

/// Everything the strips cover, as one shape. Ends are cut square.
pub(crate) fn outline(
    centreline: &Centreline,
    heights: &[f64],
    placement: Placement,
) -> Result<Outline, ModelError> {
    let strips = cut(centreline, heights, placement, Folds::Keep)?;
    let whole = Strip::around(&strips);
    if !whole.iter().all(|p| p.is_finite()) {
        return Err(ModelError::NonFinitePosition);
    }
    if !Strip::any_lap(&strips) {
        return Ok(Outline {
            boundary: whole,
            holes: Vec::new(),
        });
    }
    let triangles: Vec<[Point; 3]> = strips.iter().flat_map(Strip::triangles).collect();
    let thickest = heights.iter().copied().fold(0.0, f64::max);
    let furthest = thickest * placement.share(1.0).max(placement.share(-1.0));
    let rings = union(&triangles, SMALLEST_HOLE * furthest * furthest);
    if rings.is_empty() {
        return Err(ModelError::NonFinitePosition);
    }
    Ok(Outline::from_rings(rings))
}

/// The same shape cut at its corners. Strips may lie over themselves and each other.
pub(crate) fn strips(
    centreline: &Centreline,
    heights: &[f64],
    placement: Placement,
) -> Result<Vec<Strip>, ModelError> {
    cut(centreline, heights, placement, Folds::Skip)
}

/// What to do where a curve tightens so quickly that its inner edge steps back.
#[derive(Clone, Copy, PartialEq)]
enum Folds {
    /// Follow it exactly, to find all that is covered.
    Keep,
    /// Leave those points out, so that the edge only runs forward and can be meshed.
    Skip,
}

fn cut(
    centreline: &Centreline,
    heights: &[f64],
    placement: Placement,
    folds: Folds,
) -> Result<Vec<Strip>, ModelError> {
    let curve = HeightCurve::new(&centreline.distances, heights);
    let edge_on = |side: f64| {
        let line = Line {
            side,
            share: placement.share(side),
            way: 1.0,
        };
        edge(centreline, heights, &curve, line, folds)
    };
    let (left, right) = (edge_on(1.0)?, edge_on(-1.0)?);
    Ok((centreline.cuts())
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

/// A line along a member, beside its centreline.
#[derive(Clone, Copy)]
struct Line {
    /// 1 for left of the centreline and -1 for right.
    side: f64,
    /// How much of the height is on this side.
    share: f64,
    /// How far it is on the way from the centreline to the edge on this side. The edge itself is at 1.
    way: f64,
}

/// Such a line from start to end, cut at each corner.
fn edge(
    centreline: &Centreline,
    heights: &[f64],
    curve: &HeightCurve,
    Line { side, share, way }: Line,
    folds: Folds,
) -> Result<Vec<Vec<EdgePoint>>, ModelError> {
    let pieces = &centreline.pieces;
    let mut corners: Vec<Corner> = (0..heights.len())
        .map(|i| {
            let (a, b) = centreline.around(i);
            let distance = heights[i] * share;
            Corner::new(
                a.position,
                a.direction,
                b.direction,
                side * a.reach(distance, side).min(b.reach(distance, side)),
                share == 1.0,
            )
        })
        .collect();

    make_room(&mut corners, &centreline.distances);
    // Only now, so that a line beside the edge bends or laps where the edge does.
    for corner in &mut corners {
        corner.move_in(way);
    }

    // The inside of a bend swallows nearby points. Those just beyond it go too, because they
    // would make tiny edges.
    let swallowed = |distance: f64| {
        (corners.iter().zip(&centreline.distances))
            .any(|(corner, at)| (distance - at).abs() < 1.1 * corner.inset)
    };
    let mut strips = Vec::new();
    let mut strip = corners[0].leaving(centreline.distances[0]);
    for (i, samples) in pieces.iter().enumerate() {
        let offset = |s: &Sample| {
            let distance = curve.at(i, s.distance) * share;
            s.position + s.direction.left() * (side * way * s.reach(distance, side))
        };
        let reversal = (samples.windows(2))
            .position(|w| w[0].direction.dot(w[1].direction) <= 0.0)
            .map(|step| &samples[step]);
        if let Some(sample) = reversal {
            let (start, end) = (centreline.distances[i], centreline.distances[i + 1]);
            let nearer_end = sample.distance - start > end - sample.distance;
            return Err(ModelError::BendTooTight {
                station: i + usize::from(nearer_end),
            });
        }

        let at = centreline.distances[i];
        if corners[i].bends {
            strip.extend(corners[i].arriving(at));
            strips.push(std::mem::replace(&mut strip, corners[i].leaving(at)));
        } else if i > 0 && !swallowed(at) {
            strip.extend(corners[i].leaving(at));
        }
        for s in &samples[1..samples.len() - 1] {
            let position = offset(s);
            let advances = strip
                .last()
                .is_none_or(|p| (position - p.position).dot(s.direction) > 0.0);
            if (advances || folds == Folds::Keep) && !swallowed(s.distance) {
                strip.push(EdgePoint {
                    along: s.distance,
                    position,
                });
            }
        }
    }
    let last = heights.len() - 1;
    strip.extend(corners[last].arriving(centreline.distances[last]));
    strips.push(strip);
    Ok(strips)
}

/// Stops bends from sharing a line where their insides do not fit between them. The largest gives
/// way first. Stations on a straight run between two bends do not limit either.
fn make_room(corners: &mut [Corner], distances: &[f64]) {
    let last = corners.len() - 1;
    let stops: Vec<usize> = (0..=last)
        .filter(|&i| i == 0 || i == last || corners[i].bends)
        .collect();
    let mut largest_first = stops.clone();
    largest_first.sort_by(|&i, &j| corners[j].inset.total_cmp(&corners[i].inset));
    for i in largest_first {
        let crowded = stops.windows(2).any(|w| {
            let room = distances[w[1]] - distances[w[0]];
            // An exact fit counts as crowded, however the distances were rounded.
            let free = room - corners[w[0]].inset - corners[w[1]].inset;
            w.contains(&i) && free <= ROUNDING * room
        });
        if corners[i].inset > 0.0 && crowded {
            corners[i].lap();
        }
    }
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
    /// How far the edge is from the centreline, positive to the left.
    offset: f64,
    /// Where the edge ends before the corner and starts after it. Each is one point, or two where
    /// the tip is cut off. They share the point in the middle of the corner.
    arriving: Vec<Point>,
    leaving: Vec<Point>,
    /// False where the centreline runs straight on, or curves smoothly, through the station.
    bends: bool,
    /// Length of centreline on either side whose edge is swallowed by the inside of the bend.
    inset: f64,
}

impl Corner {
    /// The edge stays as far from the centreline,
    /// measured square to the centreline, on both sides of the bend.
    ///
    /// Where the centreline turns straight back, either side could be the outside. If all of the
    /// material is on this one, it is, so that the material goes around the point in one piece.
    fn new(at: Point, before: Point, after: Point, offset: f64, has_all: bool) -> Self {
        let turn = before.cross(after).atan2(before.dot(after));
        let (sin, cos) = (turn.abs() / 2.0).sin_cos();
        let sum = before + after;
        // A full reversal has no middle direction, only rounding. Its outside is straight ahead.
        let reverses = sum.length() <= ROUNDING;
        let along = if !reverses {
            sum * (1.0 / sum.length())
        } else if has_all {
            before.left() * -offset.signum()
        } else {
            before.left() * turn.signum()
        };
        let outward = along.left() * offset.signum();
        let distance = offset.abs();
        let bends = is_bend(before, after);
        let inside = bends && turn * offset > 0.0 && !(reverses && has_all);
        // An edge on the centreline has no tip.
        if inside || distance == 0.0 || cos * MITRE_LIMIT >= 1.0 - ROUNDING {
            return Self {
                at,
                before,
                after,
                offset,
                arriving: vec![at + outward * (distance / cos)],
                leaving: vec![at + outward * (distance / cos)],
                bends,
                inset: if inside { distance * sin / cos } else { 0.0 },
            };
        }
        let reach = distance * MITRE_LIMIT;
        let tip = at + outward * reach;
        let half_cut = along * ((distance - reach * cos) / sin);
        Self {
            at,
            before,
            after,
            offset,
            arriving: vec![tip - half_cut, tip],
            leaving: vec![tip, tip + half_cut],
            bends,
            inset: 0.0,
        }
    }

    /// Turns the corner of an edge into that of a line this share of the way to it. The inset stays,
    /// so that both skip the same points.
    fn move_in(&mut self, way: f64) {
        for point in self.arriving.iter_mut().chain(&mut self.leaving) {
            *point = self.at + (*point - self.at) * way;
        }
        self.offset *= way;
    }

    /// Runs both sides square to the corner instead of meeting on a line, so that they overlap.
    fn lap(&mut self) {
        self.arriving = vec![self.at + self.before.left() * self.offset];
        self.leaving = vec![self.at + self.after.left() * self.offset];
        self.inset = 0.0;
    }

    /// The part of the corner that ends the strip before it.
    fn arriving(&self, distance: f64) -> Vec<EdgePoint> {
        self.arriving
            .iter()
            .map(|&p| self.edge_point(p, self.before, distance))
            .collect()
    }

    /// The part of the corner that starts the strip after it.
    fn leaving(&self, distance: f64) -> Vec<EdgePoint> {
        self.leaving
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
