//! Finds which of the points that rest on something lift off under a load.
//!
//! The structure is solved once with every point held to what it rests on. A point that lifts off
//! is then the same as one that is still held, with a force that cancels the pull. So no
//! stiffness has to be factorised again, only a small system with one unknown for each point.

/// The share of its hold that a point keeps after it lifts off. It keeps the small system solvable
/// when a part comes loose, and is far too little to change an answer.
const LEFT: f64 = 1e-12;
/// A part has come loose if what is left of the hold carries more than this share of the forces.
const LOOSE: f64 = 1e-5;
/// Rounds in a row that may fail to help before points change one at a time, which always ends.
const PATIENCE: usize = 5;

#[derive(Debug, Clone, Default)]
pub(crate) struct Release {
    /// N/m, for each point.
    stiffness: Vec<f64>,
    /// How far each point opens for each newton that pushes another one apart.
    openings: Vec<Vec<f64>>,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Released {
    /// The newtons that push each point apart, to cancel the pull. Zero where it still rests.
    pub apart: Vec<f64>,
    /// The point that opens furthest, if a part has come loose.
    pub falls: Option<usize>,
}

impl Release {
    /// `openings_for` gives how far all points open when one newton pushes a certain one apart.
    pub fn new(stiffness: Vec<f64>, openings_for: impl Fn(usize) -> Vec<f64>) -> Self {
        Self {
            openings: (0..stiffness.len()).map(openings_for).collect(),
            stiffness,
        }
    }

    /// `held` is how far each point would open if all were held.
    pub fn find(&self, held: &[f64]) -> Released {
        let count = held.len();
        let forces: f64 = (held.iter().zip(&self.stiffness))
            .map(|(o, k)| (o * k).abs())
            .sum();
        // Rounding must not count as lifting off, or as pressing.
        let slight = |i: usize| 1e-9 * forces / self.stiffness[i];
        let mut free = vec![false; count];
        let mut apart = vec![0.0; count];
        let (mut fewest, mut patience) = (usize::MAX, PATIENCE);
        // One at a time it can take many rounds in theory, though never in practice.
        for _ in 0..20 * count + 100 {
            let wrong: Vec<usize> = (0..count)
                .filter(|&i| {
                    if free[i] {
                        apart[i] < 0.0
                    } else {
                        let pushed: f64 = (0..count).map(|j| self.openings[j][i] * apart[j]).sum();
                        held[i] + pushed > slight(i)
                    }
                })
                .collect();
            if wrong.is_empty() {
                break;
            }
            if wrong.len() < fewest {
                (fewest, patience) = (wrong.len(), PATIENCE);
            } else {
                patience = patience.saturating_sub(1);
            }
            let last = wrong.len() - 1;
            let changing = if patience > 0 {
                &wrong[..]
            } else {
                &wrong[last..]
            };
            for &i in changing {
                free[i] = !free[i];
            }
            apart = self.cancel(held, &free);
        }
        let left: f64 = apart.iter().map(|p| LEFT * p.abs()).sum();
        let falls = (left > LOOSE * forces).then(|| {
            let opening = |i: usize| apart[i] / self.stiffness[i];
            (0..count)
                .max_by(|&i, &j| opening(i).total_cmp(&opening(j)))
                .expect("something holds")
        });
        Released { apart, falls }
    }

    /// The forces that leave no pull at the free points.
    fn cancel(&self, held: &[f64], free: &[bool]) -> Vec<f64> {
        let points: Vec<usize> = (0..held.len()).filter(|&i| free[i]).collect();
        let count = points.len();
        let mut matrix: Vec<Vec<f64>> = (points.iter().enumerate())
            .map(|(row, &i)| {
                (points[..=row].iter())
                    .map(|&j| {
                        let own = if i == j {
                            (1.0 + LEFT) / self.stiffness[i]
                        } else {
                            0.0
                        };
                        own - (self.openings[i][j] + self.openings[j][i]) / 2.0
                    })
                    .collect()
            })
            .collect();
        // Cholesky's method, by rows.
        for i in 0..count {
            let least = LEFT / self.stiffness[points[i]];
            for j in 0..=i {
                let (above, below) = matrix.split_at_mut(i);
                let row = &mut below[0];
                let other = if j < i { &above[j][..] } else { &row[..] };
                let known: f64 = row[..j].iter().zip(other).map(|(a, b)| a * b).sum();
                let rest = row[j] - known;
                row[j] = if j < i {
                    rest / above[j][j]
                } else {
                    // Rounding can leave less, where a part is loose.
                    rest.max(least).sqrt()
                };
            }
        }
        let mut x: Vec<f64> = points.iter().map(|&i| held[i]).collect();
        for i in 0..count {
            let known: f64 = (0..i).map(|j| matrix[i][j] * x[j]).sum();
            x[i] = (x[i] - known) / matrix[i][i];
        }
        for i in (0..count).rev() {
            let known: f64 = (i + 1..count).map(|j| matrix[j][i] * x[j]).sum();
            x[i] = (x[i] - known) / matrix[i][i];
        }
        let mut apart = vec![0.0; held.len()];
        for (i, newtons) in points.into_iter().zip(x) {
            apart[i] = newtons;
        }
        apart
    }
}
