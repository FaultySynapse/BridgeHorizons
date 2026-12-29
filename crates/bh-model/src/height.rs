//! A member's height: default profiles, and the values between the points.

use serde::{Deserialize, Serialize};

/// A starting shape that fills in the height at every point. The player can tune each one after.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum HeightProfile {
    Constant {
        height: f64,
    },
    Tapered {
        start: f64,
        end: f64,
    },
    /// A parabola, usually deep at the ends and slender in the middle.
    Arched {
        ends: f64,
        middle: f64,
    },
}

impl HeightProfile {
    /// Height at a fraction from 0 to 1 of the way along the member.
    pub(crate) fn at(self, fraction: f64) -> f64 {
        match self {
            Self::Constant { height } => height,
            Self::Tapered { start, end } => start * (1.0 - fraction) + end * fraction,
            Self::Arched { ends, middle } => {
                let from_middle = 2.0 * fraction - 1.0;
                middle + (ends - middle) * from_middle * from_middle
            }
        }
    }
}

/// Smooth interpolation that never goes outside the two heights it runs between, so a height
/// set at one point cannot cause a bulge or a neck elsewhere (monotone cubic, Fritsch-Butland).
pub(crate) struct HeightCurve<'a> {
    distances: &'a [f64],
    heights: &'a [f64],
    slopes: Vec<f64>,
}

impl<'a> HeightCurve<'a> {
    /// `distances` along the member must increase. Needs two or more points.
    pub(crate) fn new(distances: &'a [f64], heights: &'a [f64]) -> Self {
        let last = heights.len() - 1;
        let length = |i: usize| distances[i + 1] - distances[i];
        let grade = |i: usize| (heights[i + 1] - heights[i]) / length(i);
        let end = |near: usize, next: usize| {
            let (l0, l1, g0, g1) = (length(near), length(next), grade(near), grade(next));
            let slope = ((2.0 * l0 + l1) * g0 - l0 * g1) / (l0 + l1);
            if slope * g0 <= 0.0 {
                0.0
            } else {
                slope.abs().min(3.0 * g0.abs()).copysign(g0)
            }
        };
        let slopes = (0..=last)
            .map(|i| match i {
                _ if last == 1 => grade(0),
                0 => end(0, 1),
                _ if i == last => end(last - 1, last - 2),
                _ => {
                    let (l0, l1, g0, g1) = (length(i - 1), length(i), grade(i - 1), grade(i));
                    if g0 * g1 <= 0.0 {
                        return 0.0;
                    }
                    let (w0, w1) = (2.0 * l1 + l0, l1 + 2.0 * l0);
                    (w0 + w1) / (w0 / g0 + w1 / g1)
                }
            })
            .collect();
        Self {
            distances,
            heights,
            slopes,
        }
    }

    /// Height at `distance`, which lies between points `i` and `i + 1`.
    pub(crate) fn at(&self, i: usize, distance: f64) -> f64 {
        let length = self.distances[i + 1] - self.distances[i];
        let t = (distance - self.distances[i]) / length;
        let u = 1.0 - t;
        let (h0, h1) = (self.heights[i], self.heights[i + 1]);
        let (m0, m1) = (self.slopes[i] * length, self.slopes[i + 1] * length);
        h0 * u * u * (1.0 + 2.0 * t) + h1 * t * t * (1.0 + 2.0 * u) + (m0 * u - m1 * t) * t * u
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profiles_hit_their_defining_heights() {
        let tapered = HeightProfile::Tapered {
            start: 2.0,
            end: 1.0,
        };
        let arched = HeightProfile::Arched {
            ends: 2.0,
            middle: 1.0,
        };
        assert_eq!([0.0, 0.5, 1.0].map(|f| tapered.at(f)), [2.0, 1.5, 1.0]);
        assert_eq!([0.0, 0.5, 1.0].map(|f| arched.at(f)), [2.0, 1.0, 2.0]);
        assert_eq!(HeightProfile::Constant { height: 0.7 }.at(0.3), 0.7);
    }

    #[test]
    fn stays_between_neighbouring_heights_and_is_smooth() {
        let distances = [0.0, 1.0, 1.5, 6.0, 7.0, 9.0];
        let heights = [1.0, 0.1, 3.0, 3.1, 3.1, 0.2];
        let curve = HeightCurve::new(&distances, &heights);
        for i in 0..5 {
            let (low, high) = (
                heights[i].min(heights[i + 1]),
                heights[i].max(heights[i + 1]),
            );
            for step in 0..=50 {
                let t = f64::from(step) / 50.0;
                let h = curve.at(i, distances[i] * (1.0 - t) + distances[i + 1] * t);
                assert!(h >= low - 1e-12 && h <= high + 1e-12, "{h} in piece {i}");
            }
        }
        let e = 1e-6;
        for (i, &d) in distances.iter().enumerate().take(5).skip(1) {
            let before = (curve.at(i - 1, d) - curve.at(i - 1, d - e)) / e;
            let after = (curve.at(i, d + e) - curve.at(i, d)) / e;
            assert!((before - after).abs() < 1e-3, "slope jumps at point {i}");
        }
    }

    #[test]
    fn slope_favours_the_shorter_side() {
        // Weights 2·3+1 and 3+2·1 on slopes 1 and 2: 12 / (7/1 + 5/2).
        let curve = HeightCurve::new(&[0.0, 1.0, 4.0], &[1.0, 2.0, 8.0]);
        assert!((curve.slopes[1] - 12.0 / 9.5).abs() < 1e-12);
    }

    #[test]
    fn reproduces_straight_tapers_and_evenly_spaced_parabolas() {
        let distances = [0.0, 1.0, 4.0, 5.0];
        let curve = HeightCurve::new(&distances, &[1.0, 1.2, 1.8, 2.0]);
        assert!((curve.at(1, 2.5) - 1.5).abs() < 1e-12);

        let distances = [0.0, 2.0, 4.0];
        let curve = HeightCurve::new(&distances, &[2.0, 1.0, 2.0]);
        assert!((curve.at(0, 1.0) - 1.25).abs() < 1e-12);
        assert!((curve.at(1, 3.5) - 1.5625).abs() < 1e-12);
    }
}
