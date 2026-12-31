//! Meshes one member along its length.

use std::collections::BTreeSet;

use bh_fea::{Element, Mesh, Vec2};
use bh_model::{EdgePoint, Member, ModelError, Point, Strip};

use crate::round::Circle;

/// Elements through a member's depth. Two give stress within a few percent.
pub(crate) const ACROSS: usize = 2;
/// Metres. Soil is meshed as finely as this at its top, because it slides along bands there.
const SOIL_ELEMENT: f64 = 0.5;
/// Metres. The same for hard ground, all the way down. Smaller ones find such high stress where a member
/// presses on its corners that it would chip under ordinary bridges.
const PILING_ELEMENT: f64 = 1.0;
/// Metres. How long the elements of a layer are away from everything that is joined to it. Nothing
/// presses on it there, and long ground would take far too long with small ones all along.
const IDLE_ELEMENT: f64 = 2.5;
/// Metres. How far around what is joined to a layer its elements stay small. About as far as a slide
/// under a footing reaches.
const AROUND_JOINT: f64 = 3.0;
/// Elements that hard ground has at least, both ways. Cracks run between them, so with fewer a narrow
/// piling could hardly break but level.
const ACROSS_PILING: f64 = 4.0;
/// How many times as deep each layer of soil is as the one above it. Small elements all the way down
/// would take far longer, and what stands on the soil shears it most near the top. That is its left
/// edge, so soil has to be drawn from left to right.
const LAYER_GROWTH: f64 = 1.5;
/// Enough for a piling 20 times as deep as it is wide.
const MAX_ACROSS: usize = 80;
/// Elements along a member are made longer rather than exceed this by much.
const MAX_ALONG: usize = 400;
/// The same for the long elements of a cable, which is often far more slender. Enough for it to hang
/// in a smooth curve.
const MAX_ALONG_CABLE: usize = 80;
/// How many times longer than deep the elements of a cable are.
const CABLE_ELEMENT: f64 = 4.0;
/// Where a cable is cut back to the edge of another part, its elements are square, because no edge
/// can be fitted to long ones. This is how far that reaches beyond the edge, in depths.
const AROUND_CUT: f64 = 2.0;
/// Points at which the size of elements is chosen, per stretch.
const SIZING_STEPS: usize = 64;

/// An edge that turns by more than this, in radians, gets the end of an element there. An
/// element cannot follow a kink inside it.
const KINK: f64 = 0.2;

/// A line across the member, from its right edge to its left.
type Rib = [Vec2; 2];

pub(crate) struct Swept {
    /// One grid, or several that lie over each other where the member has no room to bend.
    /// Elements of each are ordered as in [`Mesh::mapped`], with the right edge at the bottom.
    pub mesh: Mesh,
    /// Elements through its depth.
    pub across: usize,
    /// How many of its nodes the grid has. More come after them where a circle gets finer elements.
    pub grid_nodes: usize,
    /// Whether the member lies over itself anywhere.
    pub laps: bool,
    /// Whether the end of the last grid lies along the start of the first without sharing its
    /// nodes, as in a ring that is thicker at one end than at the other.
    pub ends_touch: bool,
    /// The nodes along the right edge.
    pub right: Vec<usize>,
    /// The nodes along its first and its last end. None if it is not swept.
    pub ends: [Vec<usize>; 2],
    /// The circles that it already has holes for.
    pub holes: Vec<Circle>,
}

/// Whether a member only pulls. A circle or another preset shape has no direction to pull in, so it is
/// as solid as any other.
pub(crate) fn is_cable(member: &Member) -> bool {
    member.material.properties().only_pulls
        && member.as_circle().is_none()
        && member.as_shape().is_none()
}

/// `edges` are those that the member will be cut back to. `section` is that of all its elements.
pub(crate) fn sweep(
    member: &Member,
    section: usize,
    edges: &[[Point; 2]],
) -> Result<Swept, ModelError> {
    sweep_as(member, section, Fine::At(edges), ACROSS)
}

/// The same for a block of hard ground, which is far thicker than most members.
pub(crate) fn sweep_piling(member: &Member, edges: &[[Point; 2]]) -> Result<Swept, ModelError> {
    sweep_as(member, 0, Fine::At(edges), across_piling(member))
}

/// The same for a [layer](CurveType::Layer) of any ground. `joined` are the stretches in which others
/// are joined to it, from left to right in the design plane.
pub(crate) fn sweep_layer(member: &Member, joined: &[[f64; 2]]) -> Result<Swept, ModelError> {
    let across = if member.material.properties().slides_at.is_some() {
        ACROSS
    } else {
        across_piling(member)
    };
    sweep_as(member, 0, Fine::Near(joined), across)
}

/// How many elements hard ground has through its depth.
fn across_piling(member: &Member) -> usize {
    let deepest = deepest(member);
    let long: f64 = (member.stations.windows(2))
        .map(|w| w[1].position - w[0].position)
        .map(|way| way.x.hypot(way.y))
        .sum();
    let element = PILING_ELEMENT.min(deepest.min(long) / ACROSS_PILING);
    // Up to rounding.
    ((deepest / element - 0.1).ceil() as usize).clamp(ACROSS, MAX_ACROSS)
}

fn deepest(member: &Member) -> f64 {
    (member.stations.iter()).fold(0.0, |most: f64, s| most.max(s.height))
}

/// Where elements have to be small.
#[derive(Clone, Copy)]
enum Fine<'a> {
    /// Around the edges that a cable is cut back to. Others are as fine everywhere.
    At(&'a [[Point; 2]]),
    /// Around these stretches of a layer.
    Near(&'a [[f64; 2]]),
}

/// `across` is how many elements a solid member has through its depth.
fn sweep_as(
    member: &Member,
    section: usize,
    fine: Fine,
    across: usize,
) -> Result<Swept, ModelError> {
    let strips = member.strips()?;
    let mut sides: Vec<Sides> = strips.iter().map(Sides::new).collect();
    let is_cable = is_cable(member);
    match fine {
        Fine::At(edges) if is_cable => sides.iter_mut().for_each(|sides| sides.fit_to(edges)),
        Fine::At(_) => {}
        Fine::Near(stretches) => {
            let from = member.stations[0].position.x;
            let along = stretches.iter().map(|x| x.map(|x| x - from));
            sides[0].set_fine_near(along);
        }
    }
    // One that only pulls hardly resists being bent, which more elements through its depth would.
    let (across, along_each_depth, max_along) = if is_cable {
        (1, 1.0 / CABLE_ELEMENT, MAX_ALONG_CABLE)
    } else if member.material.properties().slides_at.is_some() {
        let deepest = deepest(member);
        let layers = (1.0 + deepest / SOIL_ELEMENT * (LAYER_GROWTH - 1.0)).log(LAYER_GROWTH);
        // The last one may be a little deeper than it should.
        let across = ((layers - 0.1).ceil() as usize).max(ACROSS);
        (across, deepest / SOIL_ELEMENT, MAX_ALONG)
    } else {
        (across, across as f64, MAX_ALONG)
    };
    let growth = if member.material.properties().slides_at.is_some() {
        LAYER_GROWTH
    } else {
        1.0
    };
    // The elements of a layer are as long however thin it gets.
    let layer = matches!(fine, Fine::Near(_)).then(|| deepest(member));
    let along_each_depth = |is_fine: bool| match (layer, is_fine) {
        (Some(depth), false) => (depth / IDLE_ELEMENT).min(along_each_depth),
        (None, true) => 1.0,
        _ => along_each_depth,
    };
    let sizings: Vec<Vec<Sizing>> = sides
        .iter()
        .map(|s| {
            s.stretches()
                .map(|(from, to)| {
                    let is_fine = s.is_fine((from + to) / 2.0);
                    Sizing::new(s, [from, to], along_each_depth(is_fine), layer, is_fine)
                })
                .collect()
        })
        .collect();
    let share_of = |most: usize, is_fine: bool| {
        let sizings = sizings.iter().flatten().filter(|s| s.is_fine == is_fine);
        (most as f64 / sizings.map(Sizing::elements).sum::<f64>()).min(1.0)
    };
    let (share, share_of_fine) = (share_of(max_along, false), share_of(MAX_ALONG, true));

    let mut grids: Vec<Vec<Rib>> = Vec::new();
    for (i, (sides, sizings)) in sides.iter().zip(&sizings).enumerate() {
        if i == 0 || !strips[i - 1].meets(&strips[i]) {
            grids.push(vec![sides.rib(sides.start)]);
        }
        let ribs = grids.last_mut().expect("the first strip starts a grid");
        for sizing in sizings {
            let share = if sizing.is_fine { share_of_fine } else { share };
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
    let line = member.line_across();
    let is_ring = align_ends(&mut grids, line);
    let mut mesh = Mesh::default();
    for ribs in &mut grids {
        unfold(ribs, line);
        mesh.append(&between(ribs, across, growth, section));
    }
    let ends_touch = is_ring && !close_ring(&mut mesh, across);
    let right: BTreeSet<usize> = (mesh.elements.iter().step_by(across))
        // The bottom side's corners and the node between them.
        .flat_map(|e| [e.nodes[0], e.nodes[1], e.nodes[4]])
        .collect();
    let nodes_of = |elements: &[Element], corners: [usize; 3]| {
        let nodes = (elements.iter()).flat_map(|e| corners.map(|corner| e.nodes[corner]));
        nodes.collect::<BTreeSet<usize>>().into_iter().collect()
    };
    let last = mesh.elements.len() - across;
    let ends = [
        nodes_of(&mesh.elements[..across], [0, 7, 3]),
        nodes_of(&mesh.elements[last..], [1, 5, 2]),
    ];
    Ok(Swept {
        grid_nodes: mesh.nodes.len(),
        mesh,
        across,
        laps: Strip::any_lap(&strips),
        ends_touch,
        right: right.into_iter().collect(),
        ends,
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

/// A grid of elements from the first line across to the last. Each is `growth` times as deep as the
/// one to its left.
fn between(ribs: &[Rib], across: usize, growth: f64, section: usize) -> Mesh {
    let last = (ribs.len() - 1) as f64;
    // How far from the left edge, as a share, after some elements. The middle one of three nodes on a
    // side has to be halfway.
    let depth = |rows: usize| {
        if growth == 1.0 {
            rows as f64 / across as f64
        } else {
            (growth.powi(rows as i32) - 1.0) / (growth.powi(across as i32) - 1.0)
        }
    };
    Mesh::mapped(ribs.len() / 2, across, section, |along, share| {
        let [right, left] = ribs[(along * last).round() as usize];
        let across = if growth == 1.0 {
            share
        } else {
            let halves = ((1.0 - share) * 2.0 * across as f64).round() as usize;
            1.0 - f64::midpoint(depth(halves / 2), depth(halves.div_ceil(2)))
        };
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
fn close_ring(mesh: &mut Mesh, across: usize) -> bool {
    let line = 2 * across + 1;
    let kept = mesh.nodes.len() - line;
    let gap = |i: usize| distance(mesh.nodes[i], mesh.nodes[kept + i]);
    let height = distance(mesh.nodes[0], mesh.nodes[line - 1]);
    if (0..line).any(|i| gap(i) > 1e-6 * height) {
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
    /// From where to where elements must be small.
    fine: Vec<[f64; 2]>,
    /// Where lines across lean to lie along the edge of another part: how far along, and how much
    /// further the right and left ends of the line there are. It changes evenly from each to the next.
    leaning: Vec<(f64, [f64; 2])>,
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
            fine: Vec::new(),
            leaning: Vec::new(),
            left,
            right,
        }
    }

    /// Makes elements small around the places where these lines cross, and end on those that go
    /// straight across.
    fn fit_to(&mut self, edges: &[[Point; 2]]) {
        self.set_fine(edges);
        self.lean_on(edges);
    }

    fn lean_on(&mut self, edges: &[[Point; 2]]) {
        /// The most that one end may be ahead of the other, in depths. Elements there would get
        /// too sharp.
        const MOST: f64 = 3.0;
        /// How far from the side of the cable the ends of a line across may be, in depths. The
        /// overlap that it comes from is drawn with fewer points along a curve.
        const NEAR: f64 = 0.3;
        /// Lines go back to square over at least this many times as far as one end is ahead.
        const BACK: f64 = 2.0;
        let end = self.cuts[self.cuts.len() - 1];
        let mut found: Vec<(f64, [f64; 2])> = Vec::new();
        for [a, b] in edges.iter().map(|edge| edge.map(|p| [p.x, p.y])) {
            let ends = |a, b| [nearest_along(&self.right, a), nearest_along(&self.left, b)];
            for [(right, off_right), (left, off_left)] in [ends(a, b), ends(b, a)] {
                let middle = f64::midpoint(right, left);
                let [from, to] = self.rib(middle);
                let depth = distance(from, to);
                let ahead = (right - left).abs();
                if off_right.max(off_left) < NEAR * depth
                    && ahead <= MOST * depth
                    && (middle - self.start).min(end - middle) >= ahead.max(1e-3 * depth)
                {
                    found.push((middle, [right - middle, left - middle]));
                }
            }
        }
        found.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut leaning: Vec<(f64, [f64; 2])> = Vec::new();
        for (middle, shifts) in found {
            let differs = |other: &(f64, [f64; 2])| (other.1[0] - shifts[0]).abs();
            let has_room = |other: &(f64, [f64; 2])| {
                middle - other.0 > (2.0 * differs(other)).max(1e-3 * shifts[0].abs())
            };
            if leaning.last().is_none_or(has_room) {
                leaning.push((middle, shifts));
            }
        }
        let (Some(&first), Some(&last)) = (leaning.first(), leaning.last()) else {
            return;
        };
        self.cuts.extend(leaning.iter().map(|(middle, _)| *middle));
        let reach = |(_, [right, left]): (f64, [f64; 2])| BACK * (right - left).abs();
        leaning.insert(0, ((first.0 - reach(first)).max(self.start), [0.0; 2]));
        leaning.push(((last.0 + reach(last)).min(end), [0.0; 2]));
        self.leaning = leaning;
        self.sort_cuts();
    }

    fn set_fine(&mut self, edges: &[[Point; 2]]) {
        for edge in edges {
            // How far along both ends of the line are, on either side.
            let places = edge.iter().flat_map(|p| {
                [&self.left, &self.right].map(|side| nearest_along(side, [p.x, p.y]))
            });
            // A line that goes through another strip is further away than this one is deep.
            let near: Vec<(f64, f64)> = places
                .filter(|&(along, away)| {
                    let [right, left] = self.rib(along);
                    away <= 1.01 * distance(right, left)
                })
                .collect();
            let Some(&(first, _)) = near.first() else {
                continue;
            };
            let alongs = || near.iter().map(|(along, _)| *along);
            let (from, to) = (
                alongs().fold(first, f64::min),
                alongs().fold(first, f64::max),
            );
            let room = |at: f64| {
                let [right, left] = self.rib(at);
                AROUND_CUT * distance(right, left)
            };
            let end = self.cuts[self.cuts.len() - 1];
            let range = [
                (from - room(from)).max(self.start),
                (to + room(to)).min(end),
            ];
            self.fine.push(range);
        }
        self.join_fine();
    }

    /// Makes elements small around these stretches.
    fn set_fine_near(&mut self, stretches: impl Iterator<Item = [f64; 2]>) {
        let end = self.cuts[self.cuts.len() - 1];
        let room = |[from, to]: [f64; 2]| {
            [
                (from - AROUND_JOINT).max(self.start),
                (to + AROUND_JOINT).min(end),
            ]
        };
        self.fine = stretches.map(room).filter(|[a, b]| a < b).collect();
        self.join_fine();
    }

    /// Those that overlap are one, and elements end where they do.
    fn join_fine(&mut self) {
        self.fine.sort_by(|a, b| a[0].total_cmp(&b[0]));
        self.fine.dedup_by(|next, kept| {
            let is_one = next[0] <= kept[1];
            if is_one {
                kept[1] = kept[1].max(next[1]);
            }
            is_one
        });
        self.cuts.extend(self.fine.as_flattened());
        self.sort_cuts();
    }

    fn sort_cuts(&mut self) {
        self.cuts.sort_by(f64::total_cmp);
        let shortest = 1e-6 * (self.cuts[self.cuts.len() - 1] - self.start);
        self.cuts.dedup_by(|next, kept| *next - *kept < shortest);
    }

    fn is_fine(&self, along: f64) -> bool {
        (self.fine.iter()).any(|[from, to]| (*from..=*to).contains(&along))
    }

    fn stretches(&self) -> impl Iterator<Item = (f64, f64)> {
        self.cuts.windows(2).map(|w| (w[0], w[1]))
    }

    fn rib(&self, along: f64) -> Rib {
        let next = self.leaning.partition_point(|(at, _)| *at < along);
        let [right, left] = match (next.checked_sub(1), self.leaning.get(next)) {
            (Some(before), Some(&(to, after))) => {
                let (from, before) = self.leaning[before];
                let share = (along - from) / (to - from);
                [0, 1].map(|side| before[side] + share * (after[side] - before[side]))
            }
            _ => [0.0; 2],
        };
        [
            point_at(&self.right, along + right),
            point_at(&self.left, along + left),
        ]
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
            position: Point { x, y },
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

/// How far along an edge the nearest place to a point is, and how far away that is.
fn nearest_along(edge: &[EdgePoint], [x, y]: Vec2) -> (f64, f64) {
    let on_piece = |w: &[EdgePoint]| {
        let (a, b) = (w[0].position, w[1].position);
        let [dx, dy] = [b.x - a.x, b.y - a.y];
        let share = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
        // Invalid where the two are at the same place.
        let share = if share.is_nan() {
            0.0
        } else {
            share.clamp(0.0, 1.0)
        };
        let along = w[0].along + share * (w[1].along - w[0].along);
        (along, (a.x + share * dx - x).hypot(a.y + share * dy - y))
    };
    (edge.windows(2).map(on_piece))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .unwrap_or((edge[0].along, f64::INFINITY))
}

/// How many elements fit along a stretch, counted from its start.
struct Sizing {
    /// Distance, and elements up to there.
    counts: Vec<[f64; 2]>,
    /// Whether the elements of a cable are to be small here.
    is_fine: bool,
}

impl Sizing {
    /// `along_each_depth` is how many there are in a length as long as the member is deep, which is
    /// `depth` if given.
    fn new(
        sides: &Sides,
        [from, to]: [f64; 2],
        along_each_depth: f64,
        depth: Option<f64>,
        is_fine: bool,
    ) -> Self {
        let mut counts = vec![[from, 0.0]];
        let mut total = 0.0;
        let mut before = sides.rib(from);
        for step in 1..=SIZING_STEPS {
            let along = from + (to - from) * step as f64 / SIZING_STEPS as f64;
            let after = sides.rib(along);
            let length = (distance(before[0], after[0]) + distance(before[1], after[1])) / 2.0;
            let depth =
                depth.unwrap_or_else(|| area([before[0], after[0], after[1], before[1]]) / length);
            total += length * along_each_depth / depth;
            counts.push([along, total]);
            before = after;
        }
        Self { counts, is_fine }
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

    #[test]
    fn a_shallow_layer_of_rock_has_as_many_elements_through_its_depth_as_a_block() {
        let depth = |curve| {
            let mut rock = member(curve, &[(0.0, 0.0, 2.0), (20.0, 0.0, 2.0)]);
            rock.material = MaterialId::Rock;
            across_piling(&rock)
        };
        assert_eq!(depth(CurveType::Layer), 4);
        assert_eq!(depth(CurveType::Straight), 4);
        let mut rock = member(CurveType::Layer, &[(0.0, 0.0, 2.0), (20.0, 0.0, 2.0)]);
        rock.material = MaterialId::Rock;
        let mesh = sweep_layer(&rock, &[]).unwrap().mesh;
        // With nothing on it, its elements are 2.5 m long.
        assert_eq!(mesh.elements.len(), 8 * 4);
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
        let mesh = sweep(member, 0, &[]).unwrap().mesh;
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
                checked_area(&sweep(&member, 0, &[]).unwrap().mesh);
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
            sweep(&wire, 0, &[]).unwrap().mesh.elements.len(),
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
            let nodes = sweep(&ring, 0, &[]).unwrap().mesh.nodes;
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
            sweep(&ring, 0, &[]).unwrap().ends_touch
        };
        for placement in [Placement::Centred, Placement::Left, Placement::Right] {
            // A perfect circle shares its nodes instead.
            assert!(!touch(placement, 5.0, 1.0));
            assert!(touch(placement, 5.0, 1.2));
            assert!(touch(placement, 5.2, 1.2));
            assert!(!touch(placement, 6.5, 1.2));
        }
    }

    #[test]
    fn a_cable_has_one_row_of_long_elements() {
        let mut rope = member(CurveType::Straight, &[(0.0, 0.0, 0.05), (10.0, 0.0, 0.05)]);
        rope.material = MaterialId::Cable;
        let swept = sweep(&rope, 0, &[]).unwrap();
        assert_eq!((swept.across, swept.mesh.elements.len()), (1, 50));
        let mut long = member(CurveType::Straight, &[(0.0, 0.0, 0.05), (100.0, 0.0, 0.05)]);
        long.material = MaterialId::Cable;
        let count = sweep(&long, 0, &[]).unwrap().mesh.elements.len();
        assert_eq!(count, MAX_ALONG_CABLE);
        // An oval of the same material is solid, also where it is long enough to be swept.
        let mut oval = member(CurveType::Oval, &[(0.0, 0.0, 1.0), (10.0, 0.0, 1.0)]);
        oval.material = MaterialId::Cable;
        assert_eq!(sweep(&oval, 0, &[]).unwrap().across, ACROSS);
    }
}
