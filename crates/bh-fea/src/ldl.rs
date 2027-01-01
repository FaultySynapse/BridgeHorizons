//! Sparse LDLᵀ factorisation of a symmetric positive definite matrix.
//!
//! The up-looking method of Davis, "Algorithm 849: A concise sparse Cholesky
//! factorization package", ACM TOMS 31(4), 2005.

/// A pivot this small next to its diagonal entry is rounding error, not stiffness.
const SINGULAR: f64 = 1e-14;
/// Taking away stiffness until less than this share of a pivot is left would mostly leave rounding error.
const WEAKENED: f64 = 1e-8;

/// The upper triangle, diagonal included, by columns. Row order within a column is free.
#[derive(Clone)]
pub(crate) struct UpperColumns {
    pub starts: Vec<usize>,
    pub rows: Vec<usize>,
    pub values: Vec<f64>,
}

impl UpperColumns {
    /// Sums repeated entries. Every `(row, column, value)` must have `row <= column`.
    pub fn from_triplets(size: usize, triplets: &[(usize, usize, f64)]) -> Self {
        let (mut matrix, places) =
            Self::zeros(size, triplets.iter().map(|&(row, column, _)| (row, column)));
        for (place, (.., value)) in places.into_iter().zip(triplets) {
            matrix.values[place] += value;
        }
        matrix
    }

    /// A matrix with room for these entries, and where each one's value is kept. Repeated entries
    /// share a place. Every `(row, column)` must have `row <= column`.
    pub fn zeros(
        size: usize,
        entries: impl Iterator<Item = (usize, usize)> + Clone,
    ) -> (Self, Vec<usize>) {
        let mut starts = vec![0; size + 1];
        for (_, column) in entries.clone() {
            starts[column + 1] += 1;
        }
        for i in 0..size {
            starts[i + 1] += starts[i];
        }
        let mut next = starts.clone();
        let mut sorted = vec![(0, 0); starts[size]];
        for (entry, (row, column)) in entries.enumerate() {
            sorted[next[column]] = (row, entry);
            next[column] += 1;
        }
        let mut rows = Vec::new();
        let mut places = vec![0; sorted.len()];
        let mut place = vec![usize::MAX; size];
        let mut merged = vec![0];
        for column in 0..size {
            let first = rows.len();
            for &(row, entry) in &sorted[starts[column]..starts[column + 1]] {
                if place[row] == usize::MAX || place[row] < first {
                    place[row] = rows.len();
                    rows.push(row);
                }
                places[entry] = place[row];
            }
            merged.push(rows.len());
        }
        let values = vec![0.0; rows.len()];
        let matrix = Self {
            starts: merged,
            rows,
            values,
        };
        (matrix, places)
    }

    /// Adds to an entry that has a place. Needs `row <= column`.
    pub fn add_at(&mut self, row: usize, column: usize, value: f64) {
        let mut places = self.starts[column]..self.starts[column + 1];
        let place = places.find(|&place| self.rows[place] == row);
        self.values[place.expect("the entry has a place")] += value;
    }

    /// `y -= A x`, for the full symmetric matrix.
    pub fn subtract_product(&self, x: &[f64], y: &mut [f64]) {
        for column in 0..x.len() {
            let range = self.starts[column]..self.starts[column + 1];
            for (&row, value) in self.rows[range.clone()].iter().zip(&self.values[range]) {
                y[row] -= value * x[column];
                if row != column {
                    y[column] -= value * x[row];
                }
            }
        }
    }
}

pub(crate) struct Ldl {
    /// Strictly lower triangle of L by columns.
    starts: Vec<usize>,
    rows: Vec<u32>,
    values: Vec<f64>,
    inverse_diagonal: Vec<f64>,
}

impl Ldl {
    /// Fails with the first column whose pivot shows no stiffness.
    pub fn new(a: &UpperColumns) -> Result<Self, usize> {
        const NONE: usize = usize::MAX;
        let n = a.starts.len() - 1;
        let column = |k: usize| a.starts[k]..a.starts[k + 1];

        // The elimination tree, and how many entries each column of L will have.
        let mut parent = vec![NONE; n];
        let mut seen = vec![NONE; n];
        let mut starts = vec![0; n + 1];
        for k in 0..n {
            seen[k] = k;
            for &row in &a.rows[column(k)] {
                let mut i = row;
                while seen[i] != k {
                    if parent[i] == NONE {
                        parent[i] = k;
                    }
                    starts[i + 1] += 1;
                    seen[i] = k;
                    i = parent[i];
                }
            }
        }
        for i in 0..n {
            starts[i + 1] += starts[i];
        }

        let mut rows = vec![0u32; starts[n]];
        let mut values = vec![0.0; starts[n]];
        let mut inverse_diagonal = vec![0.0; n];
        let mut end = starts.clone();
        let mut work = vec![0.0; n];
        let mut pattern = vec![0; n];
        seen.fill(NONE);
        for k in 0..n {
            // Row k of L is non-zero along tree paths, visited here from leaves to root.
            let mut top = n;
            seen[k] = k;
            for p in column(k) {
                let mut i = a.rows[p];
                work[i] = a.values[p];
                let mut length = 0;
                while seen[i] != k {
                    pattern[length] = i;
                    length += 1;
                    seen[i] = k;
                    i = parent[i];
                }
                while length > 0 {
                    length -= 1;
                    top -= 1;
                    pattern[top] = pattern[length];
                }
            }
            let diagonal = std::mem::take(&mut work[k]);
            let mut pivot = diagonal;
            for &i in &pattern[top..] {
                let y = std::mem::take(&mut work[i]);
                let filled = starts[i]..end[i];
                for (&row, value) in rows[filled.clone()].iter().zip(&values[filled]) {
                    work[row as usize] -= value * y;
                }
                let l = y * inverse_diagonal[i];
                pivot -= l * y;
                rows[end[i]] = k as u32;
                values[end[i]] = l;
                end[i] += 1;
            }
            if pivot.is_nan() || pivot <= SINGULAR * diagonal {
                return Err(k);
            }
            inverse_diagonal[k] = 1.0 / pivot;
        }
        Ok(Self {
            starts,
            rows,
            values,
            inverse_diagonal,
        })
    }

    pub fn solve_in_place(&self, x: &mut [f64]) {
        let column = |j: usize| {
            let range = self.starts[j]..self.starts[j + 1];
            self.rows[range.clone()].iter().zip(&self.values[range])
        };
        for j in 0..x.len() {
            let xj = x[j];
            for (&row, value) in column(j) {
                x[row as usize] -= value * xj;
            }
        }
        for (x, d) in x.iter_mut().zip(&self.inverse_diagonal) {
            *x *= d;
        }
        for j in (0..x.len()).rev() {
            let sum: f64 = column(j).map(|(&row, value)| value * x[row as usize]).sum();
            x[j] -= sum;
        }
    }

    /// Brings it up to date after `stiffness` times the square of a sum of unknowns was added to the
    /// matrix, or taken away. `sum` has a factor for each unknown, and all of its pairs need to have had
    /// a place in the matrix. `None` if that leaves no stiffness, which spoils it.
    ///
    /// Method C1 of Gill, Golub, Murray and Saunders, "Methods for modifying matrix factorizations",
    /// 1974, along the path in the elimination tree that Davis and Hager describe.
    #[must_use]
    pub fn add(&mut self, stiffness: f64, sum: &[(usize, f64)]) -> Option<()> {
        let mut work = vec![0.0; self.inverse_diagonal.len()];
        for &(i, factor) in sum {
            work[i] += factor;
        }
        let mut left = stiffness;
        // One without a share may have no place next to the others.
        let shares = sum.iter().filter(|(_, factor)| *factor != 0.0);
        let mut next = shares.map(|&(i, _)| i).min();
        while let Some(j) = next {
            let column = self.starts[j]..self.starts[j + 1];
            // The first entry below the diagonal is the parent in the tree.
            next = self.rows[column.clone()].first().map(|&row| row as usize);
            let at = work[j];
            let before = 1.0 / self.inverse_diagonal[j];
            let pivot = before + left * at * at;
            if pivot.is_nan() || pivot <= WEAKENED * before {
                return None;
            }
            self.inverse_diagonal[j] = 1.0 / pivot;
            let share = left * at / pivot;
            left *= before / pivot;
            for (&row, value) in self.rows[column.clone()]
                .iter()
                .zip(&mut self.values[column])
            {
                let row = row as usize;
                work[row] -= at * *value;
                *value += share * work[row];
            }
        }
        Some(())
    }

    pub fn stored_entries(&self) -> usize {
        self.values.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solves_a_small_system_with_repeated_entries_and_fill() {
        // [4 1 1; 1 3 0; 1 0 2], with the first entry given in two parts.
        let a = UpperColumns::from_triplets(
            3,
            &[
                (0, 0, 3.0),
                (0, 1, 1.0),
                (1, 1, 3.0),
                (0, 2, 1.0),
                (2, 2, 2.0),
                (0, 0, 1.0),
            ],
        );
        let ldl = Ldl::new(&a).unwrap();
        assert_eq!(ldl.stored_entries(), 3);
        let mut x = [4.0 + 2.0 + 3.0, 1.0 + 6.0, 1.0 + 6.0];
        let mut left_over = x;
        a.subtract_product(&[1.0, 2.0, 3.0], &mut left_over);
        assert_eq!(left_over, [0.0; 3]);
        ldl.solve_in_place(&mut x);
        for (x, expected) in x.iter().zip([1.0, 2.0, 3.0]) {
            assert!((x - expected).abs() < 1e-14);
        }
    }

    #[test]
    fn follows_stiffness_that_is_added_and_taken_away() {
        // A chain of springs from a wall, with room for one between the first and the third.
        let chain = |extra: f64| {
            let mut a = vec![(3, 3, 1.0)];
            for i in 0..3 {
                a.extend([(i, i, 2.0), (i, i + 1, -1.0)]);
            }
            a.extend([(0, 0, extra), (0, 2, -extra), (2, 2, extra)]);
            Ldl::new(&UpperColumns::from_triplets(4, &a)).unwrap()
        };
        let solve = |ldl: &Ldl| {
            let mut x = [1.0, -2.0, 3.0, 0.5];
            ldl.solve_in_place(&mut x);
            x
        };
        let mut ldl = chain(0.0);
        let between = [(2, -1.0), (0, 1.0)];
        for (change, extra) in [(5.0, 5.0), (-4.0, 1.0), (-1.0, 0.0)] {
            ldl.add(change, &between).unwrap();
            for (x, expected) in solve(&ldl).iter().zip(solve(&chain(extra))) {
                assert!((x - expected).abs() < 1e-12, "{x} {expected}");
            }
        }
        assert_eq!(ldl.add(-5.0, &between), None);
    }

    #[test]
    fn an_unknown_without_a_share_does_not_need_a_place_next_to_the_others() {
        // The first is only next to the last, so nothing leads from it to the two that change.
        let matrix = |extra: f64| {
            let mut a: Vec<_> = (0..4).map(|i| (i, i, 4.0)).collect();
            a.extend([(0, 3, -1.0), (1, 2, -1.0), (2, 3, -1.0)]);
            a.extend([(1, 1, extra), (1, 2, -extra), (2, 2, extra)]);
            Ldl::new(&UpperColumns::from_triplets(4, &a)).unwrap()
        };
        let mut ldl = matrix(0.0);
        ldl.add(2.0, &[(0, 0.0), (1, 1.0), (2, -1.0)]).unwrap();
        let (mut found, mut expected) = ([1.0, -2.0, 3.0, 0.5], [1.0, -2.0, 3.0, 0.5]);
        ldl.solve_in_place(&mut found);
        matrix(2.0).solve_in_place(&mut expected);
        for (a, b) in found.iter().zip(expected) {
            assert!((a - b).abs() < 1e-12, "{a} {b}");
        }
    }

    #[test]
    fn reports_a_singular_column() {
        let a = UpperColumns::from_triplets(2, &[(0, 0, 1.0), (0, 1, -1.0), (1, 1, 1.0)]);
        assert_eq!(Ldl::new(&a).err(), Some(1));
    }
}
