use crate::Vec2;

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

    pub(crate) fn corners(&self, element: usize) -> [Vec2; 8] {
        self.elements[element].nodes.map(|n| self.nodes[n])
    }
}
