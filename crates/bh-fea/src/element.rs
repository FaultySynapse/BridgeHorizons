//! The 8-node quadrilateral.
//!
//! Local coordinates run from -1 to 1. Nodes go anticlockwise: four corners from
//! (-1, -1), then the four midsides starting on the bottom side.

use crate::{Strain, Vec2};

pub(crate) const LOCAL_NODES: [Vec2; 8] = [
    [-1.0, -1.0],
    [1.0, -1.0],
    [1.0, 1.0],
    [-1.0, 1.0],
    [0.0, -1.0],
    [1.0, 0.0],
    [0.0, 1.0],
    [-1.0, 0.0],
];

/// 1/√3. All four integration weights are 1.
const G: f64 = 0.577_350_269_189_625_8;

pub(crate) const GAUSS_2X2: [Vec2; 4] = [[-G, -G], [G, -G], [G, G], [-G, G]];

/// Points and weights on [-1, 1] that integrate polynomials up to degree 5.
pub(crate) const GAUSS_3: [(f64, f64); 3] = [
    (-0.774_596_669_241_483_4, 5.0 / 9.0),
    (0.0, 8.0 / 9.0),
    (0.774_596_669_241_483_4, 5.0 / 9.0),
];

/// Points and weights for stiffness: 3×3.
///
/// The common 2×2 rule leaves an element one way to deform without strain, which made pieces
/// one element wide far too soft at point supports and ties.
pub(crate) fn gauss_3x3() -> impl Iterator<Item = (Vec2, f64)> {
    GAUSS_3
        .into_iter()
        .flat_map(|(x, a)| GAUSS_3.map(|(y, b)| ([x, y], a * b)))
}

/// A side of an element, named in its local coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Bottom,
    Right,
    Top,
    Left,
}

impl Side {
    /// Local position at `s` in [-1, 1], and the local direction of travel.
    pub(crate) fn at(self, s: f64) -> (Vec2, Vec2) {
        match self {
            Self::Bottom => ([s, -1.0], [1.0, 0.0]),
            Self::Right => ([1.0, s], [0.0, 1.0]),
            Self::Top => ([s, 1.0], [1.0, 0.0]),
            Self::Left => ([-1.0, s], [0.0, 1.0]),
        }
    }

    /// Local position at `s` in [-1, 1] when going round the element anticlockwise.
    pub(crate) fn anticlockwise(self, s: f64) -> Vec2 {
        match self {
            Self::Bottom | Self::Right => self.at(s).0,
            Self::Top | Self::Left => self.at(-s).0,
        }
    }
}

/// The nodes at the start, middle and end of a side when going round anticlockwise.
pub(crate) fn curved_side(side: Side) -> [usize; 3] {
    match side {
        Side::Bottom => [0, 4, 1],
        Side::Right => [1, 5, 2],
        Side::Top => [2, 6, 3],
        Side::Left => [3, 7, 0],
    }
}

pub(crate) fn shape([x, y]: Vec2) -> [f64; 8] {
    std::array::from_fn(|i| {
        let [a, b] = LOCAL_NODES[i];
        if i < 4 {
            0.25 * (1.0 + a * x) * (1.0 + b * y) * (a * x + b * y - 1.0)
        } else if a == 0.0 {
            0.5 * (1.0 - x * x) * (1.0 + b * y)
        } else {
            0.5 * (1.0 + a * x) * (1.0 - y * y)
        }
    })
}

/// Derivatives of [`shape`] along the local axes.
fn local_gradients([x, y]: Vec2) -> [Vec2; 8] {
    std::array::from_fn(|i| {
        let [a, b] = LOCAL_NODES[i];
        if i < 4 {
            [
                0.25 * a * (1.0 + b * y) * (2.0 * a * x + b * y),
                0.25 * b * (1.0 + a * x) * (a * x + 2.0 * b * y),
            ]
        } else if a == 0.0 {
            [-x * (1.0 + b * y), 0.5 * b * (1.0 - x * x)]
        } else {
            [0.5 * a * (1.0 - y * y), -y * (1.0 + a * x)]
        }
    })
}

/// Rows are the derivatives of position along each local axis.
pub(crate) fn jacobian(corners: &[Vec2; 8], at: Vec2) -> [Vec2; 2] {
    let mut j = [[0.0; 2]; 2];
    for (g, p) in local_gradients(at).iter().zip(corners) {
        for (row, d) in j.iter_mut().zip(g) {
            row[0] += d * p[0];
            row[1] += d * p[1];
        }
    }
    j
}

pub(crate) fn determinant(j: [Vec2; 2]) -> f64 {
    j[0][0] * j[1][1] - j[0][1] * j[1][0]
}

/// Shape function derivatives along x and y, and the area scale.
pub(crate) fn gradients(nodes: &[Vec2; 8], at: Vec2) -> ([Vec2; 8], f64) {
    let j = jacobian(nodes, at);
    let det = determinant(j);
    let global = local_gradients(at).map(|[a, b]| {
        [
            (j[1][1] * a - j[0][1] * b) / det,
            (j[0][0] * b - j[1][0] * a) / det,
        ]
    });
    (global, det)
}

pub(crate) fn strain(gradients: &[Vec2; 8], displacements: &[Vec2; 8]) -> Strain {
    let mut e = Strain {
        xx: 0.0,
        yy: 0.0,
        gamma_xy: 0.0,
    };
    for ([gx, gy], [u, v]) in gradients.iter().zip(displacements) {
        e.xx += gx * u;
        e.yy += gy * v;
        e.gamma_xy += gy * u + gx * v;
    }
    e
}

/// Weights that carry values from the 2×2 points to local position `at`.
///
/// Stress is most accurate at those points, so it is sampled there and extended.
pub(crate) fn extrapolation([x, y]: Vec2) -> [f64; 4] {
    GAUSS_2X2.map(|[a, b]| 0.25 * (1.0 + x / a) * (1.0 + y / b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_shape_function_is_one_at_its_own_node_only() {
        for (i, at) in LOCAL_NODES.iter().enumerate() {
            for (j, n) in shape(*at).iter().enumerate() {
                assert_eq!(*n, if i == j { 1.0 } else { 0.0 });
            }
        }
    }

    #[test]
    fn sides_run_through_their_nodes_anticlockwise() {
        for side in [Side::Bottom, Side::Right, Side::Top, Side::Left] {
            for (node, s) in curved_side(side).into_iter().zip([-1.0, 0.0, 1.0]) {
                assert_eq!(LOCAL_NODES[node], side.anticlockwise(s));
            }
        }
    }

    #[test]
    fn gradients_match_finite_differences() {
        let (at, h) = ([0.3, -0.7], 1e-6);
        let exact = local_gradients(at);
        for axis in 0..2 {
            let (mut lo, mut hi) = (at, at);
            lo[axis] -= h;
            hi[axis] += h;
            for ((a, b), g) in shape(lo).iter().zip(shape(hi)).zip(exact) {
                assert!(((b - a) / (2.0 * h) - g[axis]).abs() < 1e-9);
            }
        }
    }

    #[test]
    fn extrapolation_reproduces_a_bilinear_field() {
        let field = |[x, y]: Vec2| 2.0 + 3.0 * x - y + 0.5 * x * y;
        for at in LOCAL_NODES {
            let value: f64 = extrapolation(at)
                .iter()
                .zip(GAUSS_2X2)
                .map(|(w, p)| w * field(p))
                .sum();
            assert!((value - field(at)).abs() < 1e-12);
        }
    }
}
