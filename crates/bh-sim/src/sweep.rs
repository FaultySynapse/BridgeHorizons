//! Meshes one member along its length.

use bh_fea::{Mesh, Vec2};
use bh_model::{EdgePoint, Member, ModelError, Strip};

/// Elements through a member's depth. Two give stress within a few percent.
pub(crate) const ACROSS: usize = 2;
/// Elements along a member are made longer rather than exceed this by much.
const MAX_ALONG: usize = 400;
/// Points at which the size of elements is chosen, per stretch.
const SIZING_STEPS: usize = 64;

/// An edge that turns by more than this, in radians, gets the end of an element there. An
/// element cannot follow a kink inside it.
const KINK: f64 = 0.2;

/// A line across the member, from its right edge to its left.
type Rib = [Vec2; 2];

/// Elements are ordered as in [`Mesh::mapped`], with the right edge at the bottom.
pub(crate) fn sweep(member: &Member, section: usize) -> Result<Mesh, ModelError> {
    let sides: Vec<Sides> = member.strips()?.iter().map(Sides::new).collect();
    let stretches: Vec<(&Sides, Sizing)> = sides
        .iter()
        .flat_map(|s| {
            s.stretches()
                .map(move |(from, to)| (s, Sizing::new(s, from, to)))
        })
        .collect();
    let wanted: f64 = stretches.iter().map(|(_, sizing)| sizing.elements()).sum();
    let share = (MAX_ALONG as f64 / wanted).min(1.0);

    let mut ribs: Vec<Rib> = vec![sides[0].rib(sides[0].start)];
    for (sides, sizing) in &stretches {
        let ends = sizing.divide(share);
        for w in ends.windows(2) {
            ribs.push(sides.rib((w[0] + w[1]) / 2.0));
            ribs.push(sides.rib(w[1]));
        }
    }
    // Sizes overflow long before positions do.
    if !ribs.iter().flatten().flatten().all(|c| c.is_finite()) {
        return Err(ModelError::NonFinitePosition);
    }
    let last = (ribs.len() - 1) as f64;
    Ok(Mesh::mapped(
        ribs.len() / 2,
        ACROSS,
        section,
        |along, across| {
            let [right, left] = ribs[(along * last).round() as usize];
            [0, 1].map(|c| right[c] * (1.0 - across) + left[c] * across)
        },
    ))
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
        // How far the inside of each corner cuts into the strip.
        let inset = |lost: [f64; 2]| {
            let lost = lost[0].max(lost[1]);
            if lost > 1e-9 * (end - start) {
                lost
            } else {
                0.0
            }
        };
        let last = |edge: &[EdgePoint]| edge[edge.len() - 1].along;
        let insets = [
            inset([left[0].along - start, right[0].along - start]),
            inset([end - last(left), end - last(right)]),
        ];
        let spare = (end - start - insets[0] - insets[1]).max(0.0);
        let fans = insets.map(|inset| (2.0 * inset).min(inset + spare / 2.0));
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
    use bh_model::{CurveType, MaterialId, Point, Station};

    use super::*;

    fn member(curve: CurveType, points: &[(f64, f64, f64)]) -> Member {
        Member {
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
        let mesh = sweep(member, 0).unwrap();
        let (meshed, drawn) = (checked_area(&mesh), member.area().unwrap());
        assert!(
            (meshed / drawn - 1.0).abs() < tolerance,
            "{meshed} != {drawn}"
        );
        mesh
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
            }
        }
    }

    #[test]
    fn corners_with_little_room_between_them_still_mesh() {
        for leg in [1.05, 1.5, 3.0] {
            assert_fills(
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
        assert_fills(&member(CurveType::Straight, &arch), 2e-3);
    }

    #[test]
    fn long_thin_member_does_not_get_countless_elements() {
        let wire = member(
            CurveType::Straight,
            &[(0.0, 0.0, 0.01), (1000.0, 0.0, 0.01)],
        );
        assert_eq!(sweep(&wire, 0).unwrap().elements.len(), MAX_ALONG * ACROSS);
    }
}
