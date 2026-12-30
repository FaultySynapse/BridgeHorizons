//! Meshes one member along its length.

use std::collections::BTreeSet;

use bh_fea::{Mesh, Vec2};
use bh_model::{EdgePoint, Member, ModelError, Strip};

use crate::round::Circle;

/// Elements through a member's depth. Two give stress within a few percent.
pub(crate) const ACROSS: usize = 2;
/// Elements along a member are made longer rather than exceed this by much.
const MAX_ALONG: usize = 400;
/// Points at which the size of elements is chosen, per stretch.
const SIZING_STEPS: usize = 64;

/// An edge that turns by more than this, in radians, gets the end of an element there. An
/// element cannot follow a kink inside it.
const KINK: f64 = 0.2;

/// The right side, for [`bh_model::Placement::share`].
const RIGHT: f64 = -1.0;

/// A line across the member, from its right edge to its left.
type Rib = [Vec2; 2];

pub(crate) struct Swept {
    /// One grid, or several that lie over each other where the member has no room to bend.
    /// Elements of each are ordered as in [`Mesh::mapped`], with the right edge at the bottom.
    pub mesh: Mesh,
    /// Whether the member lies over itself anywhere.
    pub laps: bool,
    /// Whether the end of the last grid lies along the start of the first without sharing its
    /// nodes, as in a ring that is thicker at one end than at the other.
    pub ends_touch: bool,
    /// The nodes along the right edge.
    pub right: Vec<usize>,
    /// The circles that it already has holes for.
    pub holes: Vec<Circle>,
}

pub(crate) fn sweep(member: &Member, section: usize) -> Result<Swept, ModelError> {
    let strips = member.strips()?;
    let sides: Vec<Sides> = strips.iter().map(Sides::new).collect();
    let sizings: Vec<Vec<Sizing>> = sides
        .iter()
        .map(|s| {
            s.stretches()
                .map(|(from, to)| Sizing::new(s, from, to))
                .collect()
        })
        .collect();
    let wanted: f64 = sizings.iter().flatten().map(Sizing::elements).sum();
    let share = (MAX_ALONG as f64 / wanted).min(1.0);

    let mut grids: Vec<Vec<Rib>> = Vec::new();
    for (i, (sides, sizings)) in sides.iter().zip(&sizings).enumerate() {
        if i == 0 || !strips[i - 1].meets(&strips[i]) {
            grids.push(vec![sides.rib(sides.start)]);
        }
        let ribs = grids.last_mut().expect("the first strip starts a grid");
        for sizing in sizings {
            for w in sizing.divide(share).windows(2) {
                ribs.push(sides.rib((w[0] + w[1]) / 2.0));
                ribs.push(sides.rib(w[1]));
            }
        }
    }
    // Sizes overflow long before positions do.
    if !(grids.iter().flatten().flatten().flatten()).all(|c| c.is_finite()) {
        return Err(ModelError::NonFinitePosition);
    }
    let line = member.placement.share(RIGHT);
    let is_ring = align_ends(&mut grids, line);
    let mut mesh = Mesh::default();
    for ribs in &mut grids {
        unfold(ribs, line);
        mesh.append(&between(ribs, section));
    }
    let ends_touch = is_ring && !close_ring(&mut mesh);
    let right: BTreeSet<usize> = (mesh.elements.iter().step_by(ACROSS))
        // The bottom side's corners and the node between them.
        .flat_map(|e| [e.nodes[0], e.nodes[1], e.nodes[4]])
        .collect();
    Ok(Swept {
        mesh,
        laps: Strip::any_lap(&strips),
        ends_touch,
        right: right.into_iter().collect(),
        holes: Vec::new(),
    })
}

/// Shortens the lines across the member that run into the next one, which they do on the inside of
/// a curve that opens or tightens quickly. `line` is how far the member's line is from the right
/// edge, as a share of the height.
fn unfold(ribs: &mut [Rib], line: f64) {
    /// How close to the next line one may end, as a share of the way there.
    const NEAREST: f64 = 0.98;
    /// Furthest the middle of an element's edge may be from the centre, as a share of the edge.
    /// The element folds at a quarter.
    const OFF_CENTRE: f64 = 0.15;
    let drawn = ribs.to_vec();
    let count = drawn.len();
    for (i, rib) in ribs.iter_mut().enumerate() {
        // Elements end at every other line.
        let reach = if i % 2 == 0 { 2 } else { 1 };
        let near = i.saturating_sub(reach)..(i + reach + 1).min(count);
        let [mut from, mut to] = [0.0_f64, 1.0_f64];
        for other in near.filter(|&j| j != i) {
            match crossing(drawn[i], drawn[other]) {
                // The inside of the curve is on that side of the line.
                Some(at) if at > line => to = to.min(at * NEAREST),
                Some(at) => from = from.max(1.0 - (1.0 - at) * NEAREST),
                None => {}
            }
        }
        let [right, left] = drawn[i];
        let at = |t: f64| [0, 1].map(|c| right[c] * (1.0 - t) + left[c] * t);
        *rib = [at(from), at(to)];
    }
    for i in (1..count).step_by(2) {
        for side in 0..2 {
            // An edge that had to give way is kept straight, because it has no room to bulge.
            let gave_way = (i - 1..=i + 1).any(|j| ribs[j][side] != drawn[j][side]);
            let [before, middle, after] = [i - 1, i, i + 1].map(|j| ribs[j][side]);
            let centre = [0, 1].map(|c| (before[c] + after[c]) / 2.0);
            if gave_way || distance(middle, centre) > OFF_CENTRE * distance(before, after) {
                ribs[i][side] = centre;
            }
        }
    }
}

/// Where a rib meets the line that another lies on, as a share of the way from its right end.
fn crossing(rib: Rib, other: Rib) -> Option<f64> {
    let [d, e] = [rib, other].map(|[a, b]| [b[0] - a[0], b[1] - a[1]]);
    let gap = [other[0][0] - rib[0][0], other[0][1] - rib[0][1]];
    let at = (gap[0] * e[1] - gap[1] * e[0]) / (d[0] * e[1] - d[1] * e[0]);
    (at > 0.0 && at < 1.0).then_some(at)
}

/// A grid of elements from the first line across to the last.
fn between(ribs: &[Rib], section: usize) -> Mesh {
    let last = (ribs.len() - 1) as f64;
    Mesh::mapped(ribs.len() / 2, ACROSS, section, |along, across| {
        let [right, left] = ribs[(along * last).round() as usize];
        [0, 1].map(|c| right[c] * (1.0 - across) + left[c] * across)
    })
}

/// Turns the first and last lines of a member onto one line, if it closes into a ring with
/// hardly any angle between them. They meet where the member's line crosses them, which is `line`
/// of the height from the right edge. Tells whether it does.
fn align_ends(grids: &mut [Vec<Rib>], line: f64) -> bool {
    /// Largest angle to close, in radians. A wider notch is plain to see, so it is left open.
    const LARGEST_NOTCH: f64 = 0.1;
    let first = grids[0][0];
    let last_grid = grids.len() - 1;
    let last_rib = grids[last_grid].len() - 1;
    let last = grids[last_grid][last_rib];

    let heights = [first, last].map(|[right, left]| distance(right, left));
    let [a, b] = [first, last].map(|[right, left]| {
        let height = distance(right, left);
        [0, 1].map(|c| (left[c] - right[c]) / height)
    });
    let [from, to] = [first, last].map(|[r, l]| [0, 1].map(|c| r[c] * (1.0 - line) + l[c] * line));
    let angle = (a[0] * b[1] - a[1] * b[0]).atan2(a[0] * b[0] + a[1] * b[1]);
    if distance(from, to) > 1e-6 * heights[0] || angle.abs() > LARGEST_NOTCH {
        return false;
    }
    let sum = [a[0] + b[0], a[1] + b[1]];
    let length = sum[0].hypot(sum[1]);
    let across = |height: f64| {
        [-line, 1.0 - line].map(|side| [0, 1].map(|c| from[c] + side * height * sum[c] / length))
    };
    grids[0][0] = across(heights[0]);
    grids[last_grid][last_rib] = across(heights[1]);
    true
}

/// Makes the end of a member share the nodes of its start, if they match. Tells whether they do.
fn close_ring(mesh: &mut Mesh) -> bool {
    const LINE: usize = 2 * ACROSS + 1;
    let kept = mesh.nodes.len() - LINE;
    let gap = |i: usize| distance(mesh.nodes[i], mesh.nodes[kept + i]);
    let height = distance(mesh.nodes[0], mesh.nodes[LINE - 1]);
    if (0..LINE).any(|i| gap(i) > 1e-6 * height) {
        return false;
    }
    mesh.nodes.truncate(kept);
    for node in mesh.elements.iter_mut().flat_map(|e| &mut e.nodes) {
        if *node >= kept {
            *node -= kept;
        }
    }
    true
}

/// A strip whose edges are both measured by the same distance, from `start` to `end`.
///
/// Along most of a strip, ribs are square to the centreline. Towards a corner they fan out, to
/// end on the line where two strips meet.
struct Sides {
    start: f64,
    /// Where elements must end: the strip's ends, the inner ends of the fans, and any kinks.
    cuts: Vec<f64>,
    left: Vec<EdgePoint>,
    right: Vec<EdgePoint>,
}

impl Sides {
    fn new(strip: &Strip) -> Self {
        let &Strip { start, end, .. } = strip;
        let (left, right) = (&strip.left, &strip.right);
        let last = |edge: &[EdgePoint]| edge[edge.len() - 1].along;
        // How far each end of each edge falls short of the corner, or runs past it if negative.
        let short = [
            [left[0].along - start, right[0].along - start],
            [end - last(left), end - last(right)],
        ];
        let largest = |lengths: [f64; 2]| {
            let length = lengths[0].max(lengths[1]);
            if length > 1e-9 * (end - start) {
                length
            } else {
                0.0
            }
        };
        let insets = short.map(largest);
        let reaches = short.map(|s| largest(s.map(f64::abs)));
        let spare = (end - start - insets[0] - insets[1]).max(0.0);
        let fans = [0, 1].map(|i| (2.0 * reaches[i]).min(insets[i] + spare / 2.0));
        let first = [start, start + fans[0]];
        let last = [end - fans[1], end];
        let left = fan_out(left, first, last);
        let right = fan_out(right, first, last);
        let mut cuts: Vec<f64> = [first, last].concat();
        cuts.extend(kinks(&left).chain(kinks(&right)));
        cuts.sort_by(f64::total_cmp);
        let shortest = 1e-9 * (end - start);
        cuts.dedup_by(|next, kept| *next - *kept < shortest);
        Self {
            start,
            cuts,
            left,
            right,
        }
    }

    fn stretches(&self) -> impl Iterator<Item = (f64, f64)> {
        self.cuts.windows(2).map(|w| (w[0], w[1]))
    }

    fn rib(&self, along: f64) -> Rib {
        [point_at(&self.right, along), point_at(&self.left, along)]
    }
}

/// Where an edge has a corner of its own, such as where a sharp bend's tip is cut off.
fn kinks(edge: &[EdgePoint]) -> impl Iterator<Item = f64> {
    edge.windows(3).filter_map(|w| {
        let [a, b, c] = [w[0].position, w[1].position, w[2].position];
        let (before, after) = ([b.x - a.x, b.y - a.y], [c.x - b.x, c.y - b.y]);
        let cross = before[0] * after[1] - before[1] * after[0];
        let dot = before[0] * after[0] + before[1] * after[1];
        (cross.atan2(dot).abs() > KINK).then_some(w[1].along)
    })
}

/// Measures the points in each fan by their share of the edge there, instead of square to the
/// centreline.
fn fan_out(edge: &[EdgePoint], first: [f64; 2], last: [f64; 2]) -> Vec<EdgePoint> {
    let cut = |along: f64| {
        let [x, y] = point_at(edge, along);
        EdgePoint {
            along,
            position: bh_model::Point { x, y },
        }
    };
    let between = |from: f64, to: f64| {
        edge.iter()
            .copied()
            .filter(move |p| p.along > from && p.along < to)
    };
    let mut points = Vec::with_capacity(edge.len() + 2);
    let (mut from, mut to) = (f64::NEG_INFINITY, f64::INFINITY);
    if first[1] > first[0] {
        from = first[1];
        points.extend(between(f64::NEG_INFINITY, from).chain([cut(from)]));
        spread(&mut points, first);
    }
    let tail = (last[1] > last[0]).then(|| {
        to = last[0];
        let mut tail: Vec<EdgePoint> = [cut(to)]
            .into_iter()
            .chain(between(to, f64::INFINITY))
            .collect();
        spread(&mut tail, last);
        tail
    });
    points.extend(between(from, to));
    points.extend(tail.into_iter().flatten());
    points
}

/// Measures points from `from` to `to` in proportion to the distance between them.
fn spread(points: &mut [EdgePoint], [from, to]: [f64; 2]) {
    let mut travelled = 0.0;
    let mut previous = points[0].position;
    for p in points.iter_mut() {
        travelled += (p.position.x - previous.x).hypot(p.position.y - previous.y);
        previous = p.position;
        p.along = travelled;
    }
    for p in points.iter_mut() {
        p.along = from + (to - from) * p.along / travelled;
    }
}

/// The point on an edge at a distance, or its nearest end.
fn point_at(edge: &[EdgePoint], along: f64) -> Vec2 {
    let next = edge.partition_point(|p| p.along < along);
    let after = edge[next.min(edge.len() - 1)];
    let before = edge[next.saturating_sub(1)];
    let gap = after.along - before.along;
    let share = if gap > 0.0 {
        (along - before.along) / gap
    } else {
        0.0
    };
    let (a, b) = (before.position, after.position);
    [a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share]
}

/// How many square elements fit along a stretch, counted from its start.
struct Sizing {
    /// Distance, and elements up to there.
    counts: Vec<[f64; 2]>,
}

impl Sizing {
    fn new(sides: &Sides, from: f64, to: f64) -> Self {
        let mut counts = vec![[from, 0.0]];
        let mut total = 0.0;
        let mut before = sides.rib(from);
        for step in 1..=SIZING_STEPS {
            let along = from + (to - from) * step as f64 / SIZING_STEPS as f64;
            let after = sides.rib(along);
            let length = (distance(before[0], after[0]) + distance(before[1], after[1])) / 2.0;
            let depth = area([before[0], after[0], after[1], before[1]]) / length;
            total += length * ACROSS as f64 / depth;
            counts.push([along, total]);
            before = after;
        }
        Self { counts }
    }

    fn elements(&self) -> f64 {
        self.counts[SIZING_STEPS][1]
    }

    /// Distances at the ends of each element, using `share` of the wanted number of them.
    fn divide(&self, share: f64) -> Vec<f64> {
        let total = self.elements();
        // Rounding must not add an element. Extreme shapes give an infinite or invalid total.
        let count = ((total * share - 1e-6).ceil() as usize).clamp(1, MAX_ALONG);
        (0..=count)
            .map(|i| {
                let wanted = total * i as f64 / count as f64;
                let next = self
                    .counts
                    .partition_point(|c| c[1] < wanted)
                    .clamp(1, SIZING_STEPS);
                let ([a, before], [b, after]) = (self.counts[next - 1], self.counts[next]);
                a + (b - a) * ((wanted - before) / (after - before)).clamp(0.0, 1.0)
            })
            .collect()
    }
}

fn distance(a: Vec2, b: Vec2) -> f64 {
    (b[0] - a[0]).hypot(b[1] - a[1])
}

fn area([a, b, c, d]: [Vec2; 4]) -> f64 {
    // Half the cross product of the diagonals.
    ((c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0])).abs() / 2.0
}

#[cfg(test)]
mod tests {
    use bh_model::{CurveType, MaterialId, Placement, Point, Station};

    use super::*;

    fn member(curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
        Member {
            road: false,
            placement: Placement::default(),
            material: MaterialId::Steel,
            curve,
            stations: points
                .iter()
                .map(|&(x, y, height)| Station {
                    position: Point { x, y },
                    height,
                })
                .collect(),
        }
    }

    /// Checks every element and returns the total area.
    fn checked_area(mesh: &Mesh) -> f64 {
        (0..mesh.elements.len())
            .map(|e| {
                let corners = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]]
                    .map(|local| mesh.position(e, local));
                for i in 0..4 {
                    let [a, b, c] = [0, 1, 2].map(|k| corners[(i + k) % 4]);
                    let turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
                    assert!(turn > 0.0, "element {e} is folded: {corners:?}");
                }
                area(corners)
            })
            .sum()
    }

    fn assert_fills(member: &Member, tolerance: f64) -> Mesh {
        let mesh = sweep(member, 0).unwrap().mesh;
        let (meshed, drawn) = (checked_area(&mesh), member.area().unwrap());
        assert!(
            (meshed / drawn - 1.0).abs() < tolerance,
            "{meshed} != {drawn}"
        );
        mesh
    }

    /// Wherever its material lies beside its line.
    fn assert_fills_on_every_side(member: &Member, tolerance: f64) {
        for placement in [Placement::Centred, Placement::Left, Placement::Right] {
            let member = Member {
                placement,
                ..member.clone()
            };
            assert_fills(&member, tolerance);
        }
    }

    #[test]
    fn straight_beam_gets_square_elements() {
        let mesh = assert_fills(
            &member(CurveType::Straight, &[(0.0, 0.0, 1.0), (10.0, 0.0, 1.0)]),
            1e-12,
        );
        assert_eq!(mesh.elements.len(), 20 * ACROSS);
        assert_eq!(mesh.nodes[0], [0.0, -0.5]);
    }

    #[test]
    fn corners_of_any_sharpness_are_filled_without_folding() {
        for turn in [
            -170f64, -120.0, -90.0, -20.0, 20.0, 90.0, 119.0, 121.0, 170.0,
        ] {
            for heights in [[1.0; 3], [0.4, 1.5, 0.8]] {
                let (sin, cos) = turn.to_radians().sin_cos();
                let bent = member(
                    CurveType::Straight,
                    &[
                        (0.0, 0.0, heights[0]),
                        (20.0, 0.0, heights[1]),
                        (20.0 + 20.0 * cos, 20.0 * sin, heights[2]),
                    ],
                );
                assert_fills(&bent, 1e-3);
                // With all of a deep hairpin on the inside, the bend takes most of each leg, and
                // the taper there is followed less closely.
                let tolerance = if turn.abs() > 150.0 { 0.03 } else { 1e-3 };
                assert_fills_on_every_side(&bent, tolerance);
            }
        }
    }

    #[test]
    fn corners_with_little_room_between_them_still_mesh() {
        for leg in [1.05, 1.5, 3.0] {
            assert_fills_on_every_side(
                &member(
                    CurveType::Straight,
                    &[
                        (0.0, 0.0, 1.0),
                        (10.0, 0.0, 1.0),
                        (10.0, leg, 1.0),
                        (20.0, leg, 1.0),
                    ],
                ),
                1e-9,
            );
        }
    }

    #[test]
    fn curves_and_tapers_are_followed() {
        let arch = [(-10.0, 0.0, 2.0), (0.0, 6.0, 0.5), (10.0, 0.0, 2.0)];
        let mesh = assert_fills(&member(CurveType::Smooth, &arch), 2e-3);
        // Elements shrink with the depth, so more of them than the average depth needs.
        assert!(mesh.elements.len() > 40 * ACROSS);
        for curve in [CurveType::Smooth, CurveType::Straight] {
            assert_fills_on_every_side(&member(curve, &arch), 2e-3);
        }
    }

    #[test]
    fn quick_turns_beside_the_line_do_not_fold() {
        let turns = [
            [(1.0, 2.0, 1.3635), (14.0, 5.0, 1.3089), (10.0, 5.0, 1.2374)],
            [(12.0, 5.0, 1.1789), (17.0, 8.0, 1.1438), (3.0, 1.0, 0.9423)],
            [
                (14.0, 3.0, 0.9553),
                (19.0, 3.0, 0.6849),
                (10.0, 4.0, 0.3209),
            ],
        ];
        for turn in turns {
            for placement in [Placement::Left, Placement::Right] {
                let mut member = member(CurveType::Smooth, &turn);
                member.placement = placement;
                checked_area(&sweep(&member, 0).unwrap().mesh);
            }
        }
    }

    #[test]
    fn long_thin_member_does_not_get_countless_elements() {
        let wire = member(
            CurveType::Straight,
            &[(0.0, 0.0, 0.01), (1000.0, 0.0, 0.01)],
        );
        assert_eq!(
            sweep(&wire, 0).unwrap().mesh.elements.len(),
            MAX_ALONG * ACROSS
        );
    }

    #[test]
    fn ends_of_a_ring_stay_where_its_material_is() {
        let points = [(0.0, 5.0), (5.0, 0.0), (0.0, -5.0), (-5.0, 0.0), (0.0, 5.0)];
        let mut ring = member(CurveType::Smooth, &points.map(|(x, y)| (x, y, 1.0)));
        ring.stations[4].height = 1.2;
        // Drawn clockwise, so left is outside.
        for (placement, from, to) in [
            (Placement::Centred, 4.5, 5.5),
            (Placement::Left, 5.0, 6.0),
            (Placement::Right, 4.0, 5.0),
        ] {
            ring.placement = placement;
            let nodes = sweep(&ring, 0).unwrap().mesh.nodes;
            for (node, radius) in [(nodes[0], from), (nodes[2 * ACROSS], to)] {
                assert!((node[0].hypot(node[1]) - radius).abs() < 1e-9, "{node:?}");
            }
        }
    }

    #[test]
    fn only_a_narrow_notch_in_a_ring_is_closed() {
        let touch = |placement, side: f64, last_height: f64| {
            let mut ring = member(
                CurveType::Smooth,
                &[
                    (0.0, 5.0, 1.0),
                    (5.0, 0.0, 1.0),
                    (0.0, -5.0, 1.0),
                    (-side, 0.0, 1.0),
                    (0.0, 5.0, last_height),
                ],
            );
            ring.placement = placement;
            sweep(&ring, 0).unwrap().ends_touch
        };
        for placement in [Placement::Centred, Placement::Left, Placement::Right] {
            // A perfect circle shares its nodes instead.
            assert!(!touch(placement, 5.0, 1.0));
            assert!(touch(placement, 5.0, 1.2));
            assert!(touch(placement, 5.2, 1.2));
            assert!(!touch(placement, 6.5, 1.2));
        }
    }
}
