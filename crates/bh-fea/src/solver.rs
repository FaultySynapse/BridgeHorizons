use crate::element::{GAUSS_2X2, LOCAL_NODES, extrapolation, gradients, shape, strain};
use crate::ldl::{Ldl, UpperColumns};
use crate::stability::find_loose_node;
use crate::{Axis, FeaError, Loads, MaterialPoint, Model, Stress, Tie, Vec2};

/// A model with its stiffness factorised. Each solve after that is cheap.
pub struct Solver {
    model: Model,
    /// The equation for each node and axis, or `None` where a support holds it.
    equations: Vec<[Option<usize>; 2]>,
    unknowns: usize,
    factor: Ldl,
}

/// How far each node moves, in metres.
#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub displacements: Vec<Vec2>,
}

impl Solver {
    pub fn new(model: Model) -> Result<Self, FeaError> {
        model.validate()?;
        if let Some(node) = find_loose_node(&model) {
            return Err(FeaError::Unstable { node });
        }
        let (equations, unknowns) = number_equations(&model);
        let mut triplets = Vec::new();
        let mut add = |a: (usize, usize), b: (usize, usize), value: f64| {
            if let (Some(row), Some(column)) = (equations[a.0][a.1], equations[b.0][b.1])
                && row <= column
                && value != 0.0
            {
                triplets.push((row, column, value));
            }
        };
        for (i, element) in model.mesh.elements.iter().enumerate() {
            let k = element_stiffness(&model, i);
            for (a, row) in k.iter().enumerate() {
                for (b, value) in row.iter().enumerate() {
                    add(
                        (element.nodes[a / 2], a % 2),
                        (element.nodes[b / 2], b % 2),
                        *value,
                    );
                }
            }
        }
        for tie in &model.ties {
            let weights = tie_weights(&model, tie.a, tie.b);
            for (a, wa) in weights {
                for (b, wb) in weights {
                    for (i, row) in tie.stiffness.iter().enumerate() {
                        for (j, k) in row.iter().enumerate() {
                            add((a, i), (b, j), wa * wb * k);
                        }
                    }
                }
            }
        }
        let matrix = UpperColumns::from_triplets(unknowns, &triplets);
        // A backstop: loose parts were caught above, so this means stiffness lost to rounding.
        let factor = Ldl::new(&matrix).map_err(|equation| FeaError::Unstable {
            node: equations
                .iter()
                .position(|e| e.contains(&Some(equation)))
                .expect("every equation belongs to a node"),
        })?;
        Ok(Self {
            model,
            equations,
            unknowns,
            factor,
        })
    }

    pub fn model(&self) -> &Model {
        &self.model
    }

    /// Number of unknown displacements.
    pub fn unknowns(&self) -> usize {
        self.unknowns
    }

    /// Non-zeros kept by the factorisation, a measure of its memory and solve time.
    pub fn factor_entries(&self) -> usize {
        self.factor.stored_entries()
    }

    /// `loads` must have been built for this solver's model.
    pub fn solve(&self, loads: &Loads) -> Solution {
        assert_eq!(
            loads.nodal.len(),
            self.equations.len(),
            "loads built for another model"
        );
        let mut x = vec![0.0; self.unknowns];
        for (equations, force) in self.equations.iter().zip(&loads.nodal) {
            for (equation, f) in equations.iter().zip(force) {
                if let Some(i) = equation {
                    x[*i] = *f;
                }
            }
        }
        self.factor.solve_in_place(&mut x);
        Solution {
            displacements: self
                .equations
                .iter()
                .map(|e| e.map(|i| i.map_or(0.0, |i| x[i])))
                .collect(),
        }
    }

    pub fn displacement_at(&self, solution: &Solution, at: MaterialPoint) -> Vec2 {
        let nodes = self.model.mesh.elements[at.element].nodes;
        let mut u = [0.0; 2];
        for (n, node) in shape(at.local).iter().zip(nodes) {
            u[0] += n * solution.displacements[node][0];
            u[1] += n * solution.displacements[node][1];
        }
        u
    }

    pub fn stress_at(&self, solution: &Solution, at: MaterialPoint) -> Stress {
        weighted(
            &self.gauss_stresses(solution, at.element),
            extrapolation(at.local),
        )
    }

    /// Stress at an element's eight nodes, from that element alone.
    ///
    /// Neighbours agree more closely as the mesh is refined. Average them within one material
    /// for a smooth picture.
    pub fn nodal_stresses(&self, solution: &Solution, element: usize) -> [Stress; 8] {
        let sampled = self.gauss_stresses(solution, element);
        LOCAL_NODES.map(|at| weighted(&sampled, extrapolation(at)))
    }

    /// The force each support applies to the structure, in the order of [`Model::supports`].
    pub fn reactions(&self, solution: &Solution, loads: &Loads) -> Vec<f64> {
        let model = &self.model;
        let mut resisting = vec![[0.0; 2]; model.mesh.nodes.len()];
        for (i, element) in model.mesh.elements.iter().enumerate() {
            let k = element_stiffness(model, i);
            for (a, row) in k.iter().enumerate() {
                resisting[element.nodes[a / 2]][a % 2] += row
                    .iter()
                    .enumerate()
                    .map(|(b, k)| k * solution.displacements[element.nodes[b / 2]][b % 2])
                    .sum::<f64>();
            }
        }
        for tie in &model.ties {
            let force = self.tie_force(solution, tie);
            for (node, weight) in tie_weights(model, tie.a, tie.b) {
                resisting[node][0] -= weight * force[0];
                resisting[node][1] -= weight * force[1];
            }
        }
        model
            .supports
            .iter()
            .map(|&(node, axis)| {
                let axis = axis as usize;
                resisting[node][axis] - loads.nodal[node][axis]
            })
            .collect()
    }

    /// The force a tie applies to its point `a`. Point `b` gets the opposite.
    pub fn tie_force(&self, solution: &Solution, tie: &Tie) -> Vec2 {
        let a = self.displacement_at(solution, tie.a);
        let b = self.displacement_at(solution, tie.b);
        tie.stiffness
            .map(|[kx, ky]| kx * (b[0] - a[0]) + ky * (b[1] - a[1]))
    }

    fn gauss_stresses(&self, solution: &Solution, element: usize) -> [Stress; 4] {
        let e = &self.model.mesh.elements[element];
        let corners = self.model.mesh.corners(element);
        let moved = e.nodes.map(|n| solution.displacements[n]);
        let material = self.model.sections[e.section].material;
        GAUSS_2X2.map(|at| material.stress(strain(&gradients(&corners, at).0, &moved)))
    }
}

fn weighted(samples: &[Stress; 4], weights: [f64; 4]) -> Stress {
    let sum = |f: fn(&Stress) -> f64| samples.iter().zip(weights).map(|(s, w)| w * f(s)).sum();
    Stress {
        xx: sum(|s| s.xx),
        yy: sum(|s| s.yy),
        xy: sum(|s| s.xy),
    }
}

/// Node weights that give the movement of `a` relative to `b`.
fn tie_weights(model: &Model, a: MaterialPoint, b: MaterialPoint) -> [(usize, f64); 16] {
    let of = |p: MaterialPoint| (model.mesh.elements[p.element].nodes, shape(p.local));
    let ((nodes_a, a), (nodes_b, b)) = (of(a), of(b));
    std::array::from_fn(|i| {
        if i < 8 {
            (nodes_a[i], a[i])
        } else {
            (nodes_b[i - 8], -b[i - 8])
        }
    })
}

/// Rows and columns alternate x and y through the element's nodes.
fn element_stiffness(model: &Model, element: usize) -> [[f64; 16]; 16] {
    let section = model.sections[model.mesh.elements[element].section];
    let corners = model.mesh.corners(element);
    let mut k = [[0.0; 16]; 16];
    for at in GAUSS_2X2 {
        let (g, det) = gradients(&corners, at);
        let volume = det * section.thickness;
        for b in 0..16 {
            let mut unit = [[0.0; 2]; 8];
            unit[b / 2][b % 2] = 1.0;
            let s = section.material.stress(strain(&g, &unit));
            for (a, [gx, gy]) in g.iter().enumerate() {
                k[2 * a][b] += (gx * s.xx + gy * s.xy) * volume;
                k[2 * a + 1][b] += (gy * s.yy + gx * s.xy) * volume;
            }
        }
    }
    k
}

/// Numbers the unknowns in an order that keeps the factorisation sparse.
fn number_equations(model: &Model) -> (Vec<[Option<usize>; 2]>, usize) {
    let count = model.mesh.nodes.len();
    let mut neighbours = vec![Vec::new(); count];
    let mut connect = |nodes: &[usize]| {
        for &a in nodes {
            neighbours[a].extend(nodes);
        }
    };
    for e in &model.mesh.elements {
        connect(&e.nodes);
    }
    for t in &model.ties {
        connect(&tie_weights(model, t.a, t.b).map(|(node, _)| node));
    }
    let (mut starts, mut rows) = (vec![0], Vec::new());
    for list in &mut neighbours {
        list.sort_unstable();
        list.dedup();
        rows.extend_from_slice(list);
        starts.push(rows.len());
    }
    let (order, ..) = amd::order(count, &starts, &rows, &amd::Control::default())
        .expect("the graph is well formed");

    let mut held = vec![[false; 2]; count];
    for &(node, axis) in &model.supports {
        held[node][axis as usize] = true;
    }
    let mut equations = vec![[None; 2]; count];
    let mut next = 0;
    for node in order {
        for axis in [Axis::X, Axis::Y] {
            if !held[node][axis as usize] {
                equations[node][axis as usize] = Some(next);
                next += 1;
            }
        }
    }
    (equations, next)
}
