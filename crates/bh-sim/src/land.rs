//! The surface of the ground, for what falls onto it. `docs/tech/collapse.md` explains it.

use bh_fea::Vec2;

/// How far the land goes on at both ends, in metres.
const FAR: f64 = 1e5;

pub(crate) fn dot(a: Vec2, b: Vec2) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// The ground as what falls meets it: everything below one line that never goes back to the left.
#[derive(Clone)]
pub(crate) struct Land {
    line: Vec<Vec2>,
}

/// A place in the ground.
pub(crate) struct Spot {
    /// Metres from the surface.
    pub depth: f64,
    /// The nearest place on that.
    pub surface: Vec2,
    /// Away from the ground there.
    pub normal: Vec2,
}

impl Spot {
    pub fn at_depth(&self, depth: f64) -> Vec2 {
        [0, 1].map(|c| self.surface[c] - depth * self.normal[c])
    }
}

impl Land {
    /// The highest of these sides everywhere, and the floor between them. The land goes on level at both
    /// ends. `None` without any sides.
    pub fn new(tops: &[[Vec2; 2]], floor: f64) -> Option<Self> {
        /// Narrower gaps come from rounding, in metres.
        const NARROW: f64 = 1e-6;
        let mut sides = tops.to_vec();
        sides.sort_by(|a, b| a[0][0].total_cmp(&b[0][0]));
        let mut places: Vec<f64> = sides.iter().flatten().map(|p| p[0]).collect();
        places.sort_by(f64::total_cmp);
        places.dedup_by(|b, a| *b - *a < NARROW);
        let mut line: Vec<Vec2> = Vec::new();
        let mut reaching: Vec<[Vec2; 2]> = Vec::new();
        let mut next = sides.into_iter().peekable();
        for pair in places.windows(2) {
            let middle = f64::midpoint(pair[0], pair[1]);
            while let Some(side) = next.next_if(|side| side[0][0] < middle) {
                reaching.push(side);
            }
            reaching.retain(|side| side[1][0] > middle);
            let highest = (reaching.iter())
                .max_by(|a, b| height_on(a, middle).total_cmp(&height_on(b, middle)));
            for &x in pair {
                let y = highest.map_or(floor, |side| height_on(side, x).max(floor));
                add(&mut line, [x, y]);
            }
        }
        let [first, last] = [*line.first()?, *line.last()?];
        line.insert(0, [first[0] - FAR, first[1]]);
        line.push([last[0] + FAR, last[1]]);
        Some(Self { line })
    }

    /// Where a point in the ground is, or `None` if it is above.
    pub fn under(&self, [x, y]: Vec2) -> Option<Spot> {
        let after = self.line.partition_point(|p| p[0] <= x);
        let here = [
            *self.line.get(after.checked_sub(1)?)?,
            *self.line.get(after)?,
        ];
        let above = height_on(&here, x) - y;
        if above <= 0.0 {
            return None;
        }
        let mut best: Option<Spot> = None;
        for ends in self.line.windows(2) {
            let depth = best.as_ref().map_or(above, |spot| spot.depth);
            if ends[1][0] < x - depth || ends[0][0] > x + depth {
                continue;
            }
            let along = [ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]];
            let length = along[0].hypot(along[1]);
            let from = [x - ends[0][0], y - ends[0][1]];
            let share = (dot(from, along) / (length * length)).clamp(0.0, 1.0);
            let surface = [0, 1].map(|c| ends[0][c] + share * along[c]);
            let depth = (surface[0] - x).hypot(surface[1] - y);
            if best.as_ref().is_none_or(|spot| depth < spot.depth) {
                best = Some(Spot {
                    depth,
                    surface,
                    normal: [-along[1] / length, along[0] / length],
                });
            }
        }
        best
    }
}

/// Adds the next point of a line, without any that are in the way of a straight one.
fn add(line: &mut Vec<Vec2>, point: Vec2) {
    /// Metres. Only rounding.
    const NONE: f64 = 1e-9;
    let is_same = |a: Vec2, b: Vec2| (a[0] - b[0]).abs() < NONE && (a[1] - b[1]).abs() < NONE;
    if line.last().is_some_and(|&last| is_same(last, point)) {
        return;
    }
    if let [.., a, b] = line[..] {
        let [first, second] = [
            [b[0] - a[0], b[1] - a[1]],
            [point[0] - b[0], point[1] - b[1]],
        ];
        let turn = first[0] * second[1] - first[1] * second[0];
        if turn.abs() < NONE && dot(first, second) > 0.0 {
            line.pop();
        }
    }
    line.push(point);
}

/// The height of a side that is not upright, or of the line that it lies on.
fn height_on([a, b]: &[Vec2; 2], x: f64) -> f64 {
    a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_near(a: Vec2, b: Vec2) -> bool {
        (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
    }

    #[test]
    fn the_land_is_the_highest_ground_everywhere_and_the_floor_between() {
        let tops = [
            // One side of two halves, with another layer below it.
            [[0.0, 0.0], [2.0, 0.0]],
            [[2.0, 0.0], [4.0, 0.0]],
            [[0.0, -2.0], [4.0, -2.0]],
            // Up a slope.
            [[6.0, -1.0], [8.0, 1.0]],
        ];
        let land = Land::new(&tops, -3.0).unwrap();
        let expected = [
            [-FAR, 0.0],
            [0.0, 0.0],
            [4.0, 0.0],
            [4.0, -3.0],
            [6.0, -3.0],
            [6.0, -1.0],
            [8.0, 1.0],
            [8.0 + FAR, 1.0],
        ];
        assert_eq!(land.line.len(), expected.len(), "{:?}", land.line);
        assert!(land.line.iter().zip(expected).all(|(a, b)| is_near(*a, b)));
        assert!(Land::new(&[], 0.0).is_none());
    }

    #[test]
    fn a_place_in_the_ground_is_measured_to_the_nearest_surface() {
        let tops = [[[0.0, 0.0], [4.0, 0.0]], [[6.0, 0.0], [9.0, 0.0]]];
        let land = Land::new(&tops, -3.0).unwrap();
        for (at, depth, surface, normal) in [
            ([2.0, -0.5], 0.5, [2.0, 0.0], [0.0, 1.0]),
            ([3.8, -2.0], 0.2, [4.0, -2.0], [1.0, 0.0]),
            ([6.3, -2.0], 0.3, [6.0, -2.0], [-1.0, 0.0]),
            ([5.0, -3.1], 0.1, [5.0, -3.0], [0.0, 1.0]),
            ([-50.0, -1.0], 1.0, [-50.0, 0.0], [0.0, 1.0]),
        ] {
            let spot = land.under(at).unwrap();
            assert!((spot.depth - depth).abs() < 1e-9, "{at:?}: {}", spot.depth);
            assert!(is_near(spot.surface, surface) && is_near(spot.normal, normal));
        }
        assert!(land.under([2.0, 0.1]).is_none() && land.under([5.0, -2.9]).is_none());
    }
}
