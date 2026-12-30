//! Finds which of the points that rest on something lift off under a load.
//!
//! The structure is solved once with every point held to what it rests on by a soft spring. A point
//! that rests is far stiffer than that, and one that has lifted off is not held at all. Either is
//! the same as the soft spring with a force between the two sides that makes up for the difference.
//! So no stiffness has to be factorised again, only a small system with one unknown for each point.
//! The spring is soft because next to a very stiff one, rounding would hide what the structure does.

/// The share of its hold that a point keeps after it lifts off. It keeps the small system solvable
/// when a part comes loose, and is far too little to change an answer.
const LEFT: f64 = 1e-10;
/// Rounds in a row that may fail to help before points change one at a time, which always ends.
const PATIENCE: usize = 5;

#[derive(Debug, Clone, Copy)]
pub(crate) struct Hold {
    /// N/m of the spring that the structure was solved with.
    pub soft: f64,
    /// N/m that the point really pushes with while it rests.
    pub firm: f64,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct Release {
    holds: Vec<Hold>,
    /// How far each point opens for each newton that pushes another one apart.
    openings: Vec<Vec<f64>>,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Settled {
    /// The newtons that push each point apart, on top of its soft spring. Never negative.
    pub apart: Vec<f64>,
    pub rests: Vec<bool>,
}

impl Release {
    /// `openings_for` gives how far all points open when one newton pushes a certain one apart.
    pub fn new(holds: Vec<Hold>, openings_for: impl Fn(usize) -> Vec<f64>) -> Self {
        let openings: Vec<Vec<f64>> = (0..holds.len()).map(openings_for).collect();
        // The two halves are the same up to rounding.
        let even = |i: usize, j: usize| (openings[i][j] + openings[j][i]) / 2.0;
        Self {
            openings: (0..holds.len())
                .map(|i| (0..holds.len()).map(|j| even(i, j)).collect())
                .collect(),
            holds,
        }
    }

    /// `held` is how far each point opens with only the soft springs. None if there is no
    /// answer, because a part has come loose.
    ///
    /// A point that has lifted off opens by its force over its soft spring, which is very far if its
    /// part has come loose.
    pub fn find(&self, held: &[f64]) -> Option<Settled> {
        let count = held.len();
        let forces: f64 = (held.iter().zip(&self.holds))
            .map(|(opening, hold)| (opening * hold.soft).abs())
            .sum();
        // Rounding must not count as pulling, or as sinking in.
        let slight = 1e-9 * forces;
        let mut rests: Vec<bool> = held.iter().map(|&opening| opening <= 0.0).collect();
        let (mut fewest, mut patience) = (usize::MAX, PATIENCE);
        // One at a time it can take many rounds in theory, though never in practice.
        for _ in 0..4 * count + 100 {
            let apart = self.make_up(held, &rests);
            if !apart.iter().all(|newtons| newtons.is_finite()) {
                return None;
            }
            // One that rests would have to pull, or one that is off would have sunk in.
            let wrong: Vec<usize> = (0..count).filter(|&i| apart[i] < -slight).collect();
            if wrong.is_empty() {
                let apart = apart.into_iter().map(|newtons| newtons.max(0.0)).collect();
                return Some(Settled { apart, rests });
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
                rests[i] = !rests[i];
            }
        }
        None
    }

    /// The forces that make up for the soft springs. Each gives the opening `held` plus what all of
    /// them add, times the stiffness that its point has too much or too little.
    fn make_up(&self, held: &[f64], rests: &[bool]) -> Vec<f64> {
        // Those that rest come first. Then no pivot can vanish: theirs are all negative, and the
        // rest positive, whatever the order within each.
        let (mut order, off): (Vec<usize>, Vec<usize>) = (0..held.len()).partition(|&i| rests[i]);
        let resting = order.len();
        order.extend(off);
        let own = |i: usize| {
            let Hold { soft, firm } = self.holds[i];
            if rests[i] {
                -1.0 / (firm - soft)
            } else {
                (1.0 + LEFT) / soft
            }
        };
        // L D Lᵀ, by rows.
        let count = order.len();
        let mut lower: Vec<Vec<f64>> = Vec::with_capacity(count);
        let mut pivots: Vec<f64> = Vec::with_capacity(count);
        for (row, &i) in order.iter().enumerate() {
            let mut scaled = vec![0.0; row];
            for column in 0..row {
                let known = dot(&scaled[..column], &lower[column]);
                scaled[column] = -self.openings[i][order[column]] - known;
            }
            let line: Vec<f64> = scaled.iter().zip(&pivots).map(|(s, d)| s / d).collect();
            let pivot = own(i) - self.openings[i][i] - dot(&scaled, &line);
            pivots.push(if row < resting {
                pivot
            } else {
                // Rounding can leave less, where a part is loose.
                pivot.max(LEFT / self.holds[i].soft)
            });
            lower.push(line);
        }
        let mut x: Vec<f64> = order.iter().map(|&i| held[i]).collect();
        for i in 0..count {
            x[i] -= dot(&lower[i], &x[..i]);
        }
        for (x, pivot) in x.iter_mut().zip(&pivots) {
            *x /= pivot;
        }
        for i in (0..count).rev() {
            let known = x[i];
            for (x, l) in x.iter_mut().zip(&lower[i]) {
                *x -= l * known;
            }
        }
        let mut apart = vec![0.0; count];
        for (i, newtons) in order.into_iter().zip(x) {
            apart[i] = newtons;
        }
        apart
    }
}

/// Of as many as the shorter one has.
fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}
