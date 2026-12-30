use crate::element::{GAUSS_2X2, LOCAL_NODES, determinant, jacobian, shape};
use crate::{MaterialPoint, Vec2};

/// An 8-node quadrilateral. Nodes go anticlockwise: four corners, then four midsides,
/// the first midside lying between the first two corners.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Element {
    pub nodes: [usize; 8],
    /// Index into [`crate::Model::sections`].
    pub section: usize,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Mesh {
    pub nodes: Vec<Vec2>,
    pub elements: Vec<Element>,
}

impl Mesh {
    /// Maps a grid on the unit square through `shape`, which takes (along, across) in [0, 1].
    ///
    /// `shape` must keep its orientation: `across` lies to the left of `along`.
    /// Elements are ordered across first, then along, so element `(i, j)` is `i * across + j`.
    pub fn mapped(
        along: usize,
        across: usize,
        section: usize,
        shape: impl Fn(f64, f64) -> Vec2,
    ) -> Self {
        let (columns, rows) = (2 * along + 1, 2 * across + 1);
        let mut nodes = Vec::new();
        // Element centres have no node, so number the grid points that do.
        let mut number = vec![usize::MAX; columns * rows];
        for i in 0..columns {
            for j in 0..rows {
                if i % 2 == 0 || j % 2 == 0 {
                    number[i * rows + j] = nodes.len();
                    nodes.push(shape(
                        i as f64 / (columns - 1) as f64,
                        j as f64 / (rows - 1) as f64,
                    ));
                }
            }
        }
        const OFFSETS: [(usize, usize); 8] = [
            (0, 0),
            (2, 0),
            (2, 2),
            (0, 2),
            (1, 0),
            (2, 1),
            (1, 2),
            (0, 1),
        ];
        let elements = (0..along)
            .flat_map(|i| (0..across).map(move |j| (i, j)))
            .map(|(i, j)| Element {
                nodes: OFFSETS.map(|(a, b)| number[(2 * i + a) * rows + 2 * j + b]),
                section,
            })
            .collect();
        Self { nodes, elements }
    }

    /// Adds another mesh without connecting it. Returns its first node and element index.
    pub fn append(&mut self, other: &Mesh) -> (usize, usize) {
        let first = (self.nodes.len(), self.elements.len());
        self.nodes.extend(&other.nodes);
        self.elements.extend(other.elements.iter().map(|e| Element {
            nodes: e.nodes.map(|n| n + first.0),
            ..*e
        }));
        first
    }

    /// Where a local position in an element lies in the plane.
    pub fn position(&self, element: usize, local: Vec2) -> Vec2 {
        let mut position = [0.0; 2];
        for (n, p) in shape(local).iter().zip(self.corners(element)) {
            position[0] += n * p[0];
            position[1] += n * p[1];
        }
        position
    }

    /// A value at a point in the material, from one for each node.
    pub fn value_at(&self, values: &[Vec2], at: MaterialPoint) -> Vec2 {
        let mut sum = [0.0; 2];
        for (n, node) in shape(at.local).iter().zip(self.elements[at.element].nodes) {
            sum[0] += n * values[node][0];
            sum[1] += n * values[node][1];
        }
        sum
    }

    /// The local position of a point in an element, or `None` if it lies outside.
    pub fn locate(&self, element: usize, point: Vec2) -> Option<Vec2> {
        self.locate_within(element, point, 0.0)
            .map(|local| local.map(|c| c.clamp(-1.0, 1.0)))
    }

    /// Like [`Mesh::locate`], but the point can also be this far outside in local coordinates.
    pub fn locate_within(&self, element: usize, point: Vec2, beyond: f64) -> Option<Vec2> {
        const TOLERANCE: f64 = 1e-9;
        let corners = self.corners(element);
        let mut local = [0.0; 2];
        // Newton's method. It is exact at once for a parallelogram.
        for _ in 0..20 {
            let at = self.position(element, local);
            let (dx, dy) = (point[0] - at[0], point[1] - at[1]);
            let j = jacobian(&corners, local);
            let det = determinant(j);
            let step = [
                (j[1][1] * dx - j[1][0] * dy) / det,
                (j[0][0] * dy - j[0][1] * dx) / det,
            ];
            local = [local[0] + step[0], local[1] + step[1]];
            if !local.iter().all(|c| c.abs() < 10.0) {
                return None;
            }
            if step[0].abs().max(step[1].abs()) < TOLERANCE {
                let is_near = local.iter().all(|c| c.abs() <= 1.0 + beyond + TOLERANCE);
                return is_near.then_some(local);
            }
        }
        None
    }

    /// The first element that is inside out or folded anywhere, which the solver would refuse.
    pub fn inverted_element(&self) -> Option<usize> {
        (0..self.elements.len()).find(|&e| self.is_inverted(e))
    }

    /// Whether an element is inside out or folded anywhere.
    pub fn is_inverted(&self, element: usize) -> bool {
        let corners = self.corners(element);
        (GAUSS_2X2.iter().chain(&LOCAL_NODES)).any(|at| determinant(jacobian(&corners, *at)) <= 0.0)
    }

    pub(crate) fn corners(&self, element: usize) -> [Vec2; 8] {
        self.elements[element].nodes.map(|n| self.nodes[n])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locate_undoes_position_on_a_curved_element() {
        let ring = |s: f64, t: f64| {
            let (sin, cos) = (1.0 - 0.6 * s).sin_cos();
            [(2.0 + t) * cos, (2.0 + t) * sin]
        };
        let mesh = Mesh::mapped(2, 1, 0, ring);
        for local in [[0.0, 0.0], [0.9, -0.8], [-1.0, 1.0], [1.0, 0.3]] {
            let found = mesh.locate(1, mesh.position(1, local)).unwrap();
            assert!((found[0] - local[0]).hypot(found[1] - local[1]) < 1e-9);
        }
        assert_eq!(mesh.locate(1, mesh.position(0, [0.0, 0.0])), None);
        assert_eq!(mesh.locate(0, [500.0, -90.0]), None);
    }
}
