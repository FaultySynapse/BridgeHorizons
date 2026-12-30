use std::collections::{BTreeMap, BTreeSet};

use crate::contact::{Follower, Push, Rest};
use crate::element::{GAUSS_2X2, LOCAL_NODES, extrapolation, gauss_3x3, gradients, shape, strain};
use crate::ldl::{Ldl, UpperColumns};
use crate::release::{Hold, Release, Settled};
use crate::stability::{bodies_by_element, find_loose_node};
use crate::{Axis, FeaError, Loads, MaterialPoint, Model, Stiffness, Strain, Stress, Tie, Vec2};

/// The share of a contact's stiffness that is in the factorised matrix. `release.rs` says why so little.
const SOFT: f64 = 1e-3;

/// The largest share of a piece's movement that may be rounding error, estimated by solving again
/// for whatever force the first answer left out of balance. True errors can be a few times larger.
const ROUNDING: f64 = 0.005;

/// A model with its stiffness factorised. Each solve after that is cheap.
pub struct Solver {
    model: Model,
    /// The equation for each node and axis, or `None` where a support holds it.
    equations: Vec<[Option<usize>; 2]>,
    unknowns: usize,
    factor: Ldl,
    /// What the model's contacts are while everything touches.
    rests: Vec<Rest>,
    /// Lets go of those that would pull.
    release: Release,
}

/// How far each node moves, in metres.
#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub displacements: Vec<Vec2>,
}

impl Solver {
    pub fn new(model: Model) -> Result<Self, FeaError> {
        model.validate()?;
        let body_of = bodies_by_element(&model);
        let still = vec![[0.0; 2]; model.mesh.nodes.len()];
        let rests: Vec<Rest> = (Follower::all(&model).iter())
            .filter_map(|follower| follower.rest(&model, &still))
            .map(|rest| Rest {
                tie: Tie {
                    stiffness: Stiffness::along(rest.normal, SOFT * rest.stiffness),
                    ..rest.tie
                },
                ..rest
            })
            .collect();
        let ties: Vec<Tie> = (model.ties.iter().copied())
            .chain(rests.iter().map(|rest| rest.tie))
            .collect();
        if let Some(node) = find_loose_node(&model, &ties, &body_of) {
            return Err(FeaError::Unstable { node });
        }
        let (equations, unknowns) = number_equations(&model, &ties);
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
        for ((a, b), k) in tie_stiffnesses(&model, &ties) {
            let nodes = [model.mesh.elements[a].nodes, model.mesh.elements[b].nodes].concat();
            for (row, values) in k.chunks(TIED).enumerate() {
                for (column, value) in values.iter().enumerate() {
                    add(
                        (nodes[row / 2], row % 2),
                        (nodes[column / 2], column % 2),
                        *value,
                    );
                }
            }
        }
        let matrix = UpperColumns::from_triplets(unknowns, &triplets);
        // Loose parts were caught above, so a failure here is stiffness lost to rounding.
        let factor = Ldl::new(&matrix).map_err(|equation| {
            let node = equations
                .iter()
                .position(|e| e.contains(&Some(equation)))
                .expect("every equation belongs to a node");
            lost_to_rounding(&model, &rests, &body_of, node)
        })?;
        let mut solver = Self {
            model,
            equations,
            unknowns,
            factor,
            rests,
            release: Release::default(),
        };
        match solver.find_inaccurate_node(&matrix, &body_of) {
            Some(node) => Err(lost_to_rounding(
                &solver.model,
                &solver.rests,
                &body_of,
                node,
            )),
            None => {
                let hold = |rest: &Rest| Hold {
                    soft: SOFT * rest.stiffness,
                    firm: rest.stiffness,
                };
                let holds = solver.rests.iter().map(hold).collect();
                solver.release = Release::new(holds, |i| {
                    let mut loads = Loads::new(&solver.model);
                    solver.part(&mut loads, &solver.rests[i], 1.0);
                    solver.openings(&solver.solve_touching(&loads))
                });
                Ok(solver)
            }
        }
    }

    /// Adds a force that pushes the two sides of a contact point apart.
    fn part(&self, loads: &mut Loads, rest: &Rest, newtons: f64) {
        for (at, sign) in [(rest.tie.a, 1.0), (rest.tie.b, -1.0)] {
            loads
                .point(&self.model, at, rest.normal.map(|n| sign * newtons * n))
                .expect("contacts are at valid points");
        }
    }

    /// How far each contact point has opened, or sunk in if negative.
    fn openings(&self, solution: &Solution) -> Vec<f64> {
        (self.rests.iter())
            .map(|Rest { tie, normal, .. }| {
                let [a, b] = [tie.a, tie.b].map(|at| self.displacement_at(solution, at));
                (a[0] - b[0]) * normal[0] + (a[1] - b[1]) * normal[1]
            })
            .collect()
    }

    /// What each contact point that still presses does.
    pub fn pushes(&self, solution: &Solution) -> Vec<Push> {
        (self.rests.iter().zip(self.openings(solution)))
            .filter(|&(_, opening)| opening < 0.0)
            .map(|(rest, opening)| Push {
                at: [rest.tie.a, rest.tie.b],
                force: rest.normal.map(|n| -opening * rest.stiffness * n),
            })
            .collect()
    }

    /// Looks for the piece whose movement under a trial load is most lost to rounding, and
    /// returns a node on it if that is too much. Each piece is judged alone, so that a large one cannot hide a small one.
    fn find_inaccurate_node(&self, matrix: &UpperColumns, body_of: &[usize]) -> Option<usize> {
        let mut loads = Loads::new(&self.model);
        loads
            .body(&self.model, |_| [1.0, 1.0])
            .expect("the load is finite");
        let mut unbalanced = self.right_side(&loads);
        let mut x = unbalanced.clone();
        self.factor.solve_in_place(&mut x);
        matrix.subtract_product(&x, &mut unbalanced);
        self.factor.solve_in_place(&mut unbalanced);
        let correction = unbalanced;

        // A node on each piece, its largest movement and the largest correction to it.
        let mut pieces: BTreeMap<usize, (usize, f64, f64)> = BTreeMap::new();
        for (element, body) in self.model.mesh.elements.iter().zip(body_of) {
            let piece = pieces.entry(*body).or_insert((element.nodes[0], 0.0, 0.0));
            for i in element
                .nodes
                .iter()
                .flat_map(|&n| self.equations[n])
                .flatten()
            {
                // `max` would skip NaN, so let it through as infinite.
                let size = |v: f64| if v.is_nan() { f64::INFINITY } else { v.abs() };
                piece.1 = piece.1.max(size(x[i]));
                piece.2 = piece.2.max(size(correction[i]));
            }
        }
        pieces
            .into_values()
            .map(|(node, moved, corrected)| {
                let share = if corrected == 0.0 {
                    0.0
                } else if corrected.is_infinite() {
                    f64::INFINITY
                } else {
                    corrected / moved
                };
                (node, share)
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .filter(|&(_, share)| share > ROUNDING)
            .map(|(node, _)| node)
    }

    fn right_side(&self, loads: &Loads) -> Vec<f64> {
        let mut x = vec![0.0; self.unknowns];
        for (equations, force) in self.equations.iter().zip(&loads.nodal) {
            for (equation, f) in equations.iter().zip(force) {
                if let Some(i) = equation {
                    x[*i] = *f;
                }
            }
        }
        x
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
    ///
    /// Fails if a part that only rests on others lifts off or tips over.
    pub fn solve(&self, loads: &Loads) -> Result<Solution, FeaError> {
        let touching = self.solve_touching(loads);
        if self.rests.is_empty() {
            return Ok(touching);
        }
        let openings = self.openings(&touching);
        // A part that nothing can hold leaves no answer to find.
        let settled = self.release.find(&openings).ok_or_else(|| {
            let ends = self.rests.iter().flat_map(|rest| [rest.tie.a, rest.tie.b]);
            let moved = |at: &MaterialPoint| {
                let [x, y] = self.displacement_at(&touching, *at);
                x.hypot(y)
            };
            let furthest = ends.max_by(|a, b| moved(a).total_cmp(&moved(b)));
            let node = furthest.map_or(0, |at| self.model.mesh.elements[at.element].nodes[0]);
            let body_of = bodies_by_element(&self.model);
            lost_to_rounding(&self.model, &self.rests, &body_of, node)
        })?;
        if let Some(node) = self.find_fallen_node(&settled) {
            return Err(FeaError::Unstable { node });
        }
        let mut loads = loads.clone();
        for (rest, &newtons) in self.rests.iter().zip(&settled.apart) {
            self.part(&mut loads, rest, newtons);
        }
        let solution = self.solve_touching(&loads);
        // Rounding can leave a loose part a hold that is next to nothing.
        let size = self.size();
        match (solution.displacements.iter()).position(|[x, y]| x.hypot(*y) > size) {
            Some(node) => Err(FeaError::Unstable { node }),
            None => Ok(solution),
        }
    }

    /// The diagonal of the box around the structure.
    fn size(&self) -> f64 {
        let size = [0, 1].map(|c| {
            let along = || self.model.mesh.nodes.iter().map(|node| node[c]);
            along().fold(f64::MIN, f64::max) - along().fold(f64::MAX, f64::min)
        });
        size[0].hypot(size[1])
    }

    /// A node on a part that has come loose.
    fn find_fallen_node(&self, Settled { apart, rests }: &Settled) -> Option<usize> {
        /// Without a point that opens by this share of the structure's size, nothing has moved far
        /// enough to be loose. One that balances on a point is not loose either until then.
        const FAR: f64 = 0.01;
        let far = FAR * self.size();
        let points = || self.rests.iter().zip(apart).zip(rests);
        if points()
            .all(|((rest, newtons), rests)| *rests || newtons / (SOFT * rest.stiffness) < far)
        {
            return None;
        }
        let still_rest = points()
            .filter(|(_, rests)| **rests)
            .map(|((rest, _), _)| rest.tie);
        let ties: Vec<Tie> = self.model.ties.iter().copied().chain(still_rest).collect();
        find_loose_node(&self.model, &ties, &bodies_by_element(&self.model))
    }

    /// As if everything that touches were held together.
    fn solve_touching(&self, loads: &Loads) -> Solution {
        assert_eq!(
            loads.nodal.len(),
            self.equations.len(),
            "loads built for another model"
        );
        let mut x = self.right_side(loads);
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
        self.model.mesh.value_at(&solution.displacements, at)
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

    /// Strain at an element's eight nodes, from that element alone. Average it like the stress.
    pub fn nodal_strains(&self, solution: &Solution, element: usize) -> [Strain; 8] {
        let sampled = self.gauss_strains(solution, element);
        LOCAL_NODES.map(|at| weighted(&sampled, extrapolation(at)))
    }

    /// The force each support applies to the structure, in the order of [`Model::supports`].
    /// If a support is listed twice, the first gets the force and the second gets zero.
    pub fn reactions(&self, solution: &Solution, loads: &Loads) -> Vec<f64> {
        let model = &self.model;
        // What the structure needs at each supported node, less what the loads supply.
        let mut needed: BTreeMap<usize, Vec2> = model
            .supports
            .iter()
            .map(|&(node, _)| (node, loads.nodal[node].map(|f| -f)))
            .collect();
        for (i, element) in model.mesh.elements.iter().enumerate() {
            if !element.nodes.iter().any(|n| needed.contains_key(n)) {
                continue;
            }
            let k = element_stiffness(model, i);
            for (a, rows) in element.nodes.iter().zip(k.chunks(2)) {
                if let Some(force) = needed.get_mut(a) {
                    for (force, row) in force.iter_mut().zip(rows) {
                        *force += row
                            .iter()
                            .enumerate()
                            .map(|(b, k)| k * solution.displacements[element.nodes[b / 2]][b % 2])
                            .sum::<f64>();
                    }
                }
            }
        }
        let pulls = (model.ties.iter())
            .map(|tie| ([tie.a, tie.b], self.tie_force(solution, tie)))
            .chain((self.pushes(solution).into_iter()).map(|push| (push.at, push.force)));
        for ([a, b], pull) in pulls {
            for (node, weight) in tie_weights(model, a, b) {
                if let Some(force) = needed.get_mut(&node) {
                    force[0] -= weight * pull[0];
                    force[1] -= weight * pull[1];
                }
            }
        }
        model
            .supports
            .iter()
            .map(|(node, axis)| {
                let force = needed.get_mut(node).expect("one entry per support");
                std::mem::take(&mut force[*axis as usize])
            })
            .collect()
    }

    /// The force a tie applies to its point `a`. Point `b` gets the opposite.
    pub fn tie_force(&self, solution: &Solution, tie: &Tie) -> Vec2 {
        tie.pull(
            self.displacement_at(solution, tie.a),
            self.displacement_at(solution, tie.b),
        )
    }

    fn gauss_stresses(&self, solution: &Solution, element: usize) -> [Stress; 4] {
        let section = self.model.mesh.elements[element].section;
        let material = self.model.sections[section].material;
        (self.gauss_strains(solution, element)).map(|strain| material.stress(strain))
    }

    fn gauss_strains(&self, solution: &Solution, element: usize) -> [Strain; 4] {
        let corners = self.model.mesh.corners(element);
        let moved = (self.model.mesh.elements[element].nodes).map(|n| solution.displacements[n]);
        GAUSS_2X2.map(|at| strain(&gradients(&corners, at).0, &moved))
    }
}

/// For [`Stress`] or [`Strain`].
pub(crate) fn weighted<T>(samples: &[T; 4], weights: [f64; 4]) -> T
where
    T: Copy + Into<[f64; 3]> + From<[f64; 3]>,
{
    let mut sum = [0.0; 3];
    for (&sample, weight) in samples.iter().zip(weights) {
        for (sum, value) in sum.iter_mut().zip(sample.into()) {
            *sum += weight * value;
        }
    }
    sum.into()
}

/// Directions in which the nodes of two tied elements can move.
const TIED: usize = 32;

/// The stiffness that ties add between each pair of elements, by rows. Summing it first takes far
/// less memory than adding every tie on its own.
fn tie_stiffnesses(model: &Model, ties: &[Tie]) -> BTreeMap<(usize, usize), Vec<f64>> {
    let mut pairs = BTreeMap::new();
    for tie in ties {
        let sum = pairs
            .entry((tie.a.element, tie.b.element))
            .or_insert_with(|| vec![0.0; TIED * TIED]);
        let weights = tie_weights(model, tie.a, tie.b);
        let stiffness = tie.stiffness.rows();
        for (a, (_, wa)) in weights.iter().enumerate() {
            for (b, (_, wb)) in weights.iter().enumerate() {
                for (i, row) in stiffness.iter().enumerate() {
                    for (j, k) in row.iter().enumerate() {
                        sum[(2 * a + i) * TIED + 2 * b + j] += wa * wb * k;
                    }
                }
            }
        }
    }
    pairs
}

/// Node weights that give the movement of `a` relative to `b`.
pub(crate) fn tie_weights(model: &Model, a: MaterialPoint, b: MaterialPoint) -> [(usize, f64); 16] {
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
    for (at, weight) in gauss_3x3() {
        let (g, det) = gradients(&corners, at);
        let volume = weight * det * section.thickness;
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
    if model.rollers.contains(&element) {
        let (turn, stiffness) = model.turning(element);
        for (row, a) in k.iter_mut().zip(turn) {
            for (k, b) in row.iter_mut().zip(turn) {
                *k += stiffness * a * b;
            }
        }
    }
    k
}

/// What to say about a node whose movement is lost to rounding. If its part rests on others, those
/// hardly hold it. Otherwise it is hardly stiff.
fn lost_to_rounding(model: &Model, rests: &[Rest], body_of: &[usize], node: usize) -> FeaError {
    let elements = || model.mesh.elements.iter().zip(body_of);
    let body_at = |node: usize| {
        let mut around = elements().filter(|(element, _)| element.nodes.contains(&node));
        around.next().map(|(_, body)| *body)
    };
    let body = body_at(node);
    let ends = || rests.iter().flat_map(|rest| [rest.tie.a, rest.tie.b]);
    if ends().all(|end| Some(body_of[end.element]) != body) {
        return FeaError::TooFlexible { node };
    }
    // Rounding can show first in what the loose part rests on, but a support holds that.
    let held: BTreeSet<_> = (model.supports.iter())
        .map(|&(node, _)| body_at(node))
        .collect();
    let loose = ends().find(|end| !held.contains(&Some(body_of[end.element])));
    match loose {
        Some(end) if held.contains(&body) => FeaError::Unstable {
            node: model.mesh.elements[end.element].nodes[0],
        },
        _ => FeaError::Unstable { node },
    }
}

/// Numbers the unknowns in an order that keeps the factorisation sparse. `ties` are those of the
/// model, with any more that link its parts.
pub(crate) fn number_equations(model: &Model, ties: &[Tie]) -> (Vec<[Option<usize>; 2]>, usize) {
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
    for t in ties {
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
