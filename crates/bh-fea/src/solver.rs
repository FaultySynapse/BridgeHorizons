use std::collections::{BTreeMap, BTreeSet};

use crate::contact::{Follower, Push, Rest};
use crate::element::{GAUSS_2X2, LOCAL_NODES, extrapolation, gauss_3x3, gradients, shape, strain};
use crate::fibres::Fibres;
use crate::ldl::{Ldl, UpperColumns};
use crate::release::{Hold, Release, Settled};
use crate::stability::{bodies_by_element, find_loose_node, find_loose_solid};
use crate::{
    Axis, Cable, FeaError, Loads, MaterialPoint, Model, Stiffness, Strain, Stress, Tie, Vec2,
};

/// The share of a contact's stiffness that is in the factorised matrix. `release.rs` says why so little.
const SOFT: f64 = 1e-3;

/// The largest share of a piece's movement that may be rounding error, estimated by solving again
/// for whatever force the first answer left out of balance. True errors can be a few times larger.
const ROUNDING: f64 = 0.005;

/// How much firmer a cable that pulls is than in the matrix, as a share. It should be nothing, which
/// the system of `release.rs` cannot say.
const NO_FIRMER: f64 = 1e-12;

/// A model with its stiffness factorised. Each solve after that is cheap.
pub struct Solver {
    model: Model,
    /// The equation for each node and axis, or `None` where a support holds it.
    equations: Vec<[Option<usize>; 2]>,
    unknowns: usize,
    factor: Ldl,
    /// What the model's contacts are while everything touches.
    rests: Vec<Rest>,
    /// Lets go of those that would pull, and then of cables that would push. A cable is like a contact
    /// that opens as the cable gets shorter, and that is no stiffer than it already is in the matrix.
    release: Release,
    cables: Vec<Size>,
    /// For each element that is in one.
    strands: Vec<Option<Strand>>,
}

/// An element's part of a cable.
struct Strand {
    cable: usize,
    fibres: Fibres,
    /// The stress that keeps it from being moved sideways, in pascals.
    pull: f64,
}

/// How far each node moves, in metres.
#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub displacements: Vec<Vec2>,
    /// For each cable, the stress that it does not push with because it is slack, in pascals.
    slack: Vec<f64>,
}

/// A cable's volume, and about how long it is.
struct Size {
    volume: f64,
    length: f64,
}

impl Solver {
    /// Cables only hold along their length. [`Solver::under`] has more to go by.
    pub fn new(model: Model) -> Result<Self, FeaError> {
        let pulls = vec![0.0; model.cables.len()];
        Self::with_pulls(model, &pulls)
    }

    /// Counts how cables resist being moved sideways once they pull, as they do under these loads.
    /// Without that, a curved cable that others hang from would seem to give way. Loads that are added
    /// later do not count for this, so they move such a cable somewhat too far.
    pub fn under(model: Model, loads: &Loads) -> Result<Self, FeaError> {
        /// Far more than it takes, unless cables take turns in going slack.
        const ROUNDS: usize = 8;
        /// As a share of the strongest pull.
        const CLOSE: f64 = 0.01;
        /// Strain that all cables are thought to have at first. A tight cable finds its load, where a
        /// loose one would let everything fall.
        const TIGHT: f64 = 1e-3;
        /// Strain that is left in a slack one. It still hangs between its ends, and its own weight over
        /// ten metres or so pulls about as hard as this.
        const SLACK: f64 = 2e-5;
        if model.cables.is_empty() {
            return Self::new(model);
        }
        model.validate()?;
        let stiffness = |cable: &Cable| {
            let (element, _) = cable.elements[0];
            let section = model.sections[model.mesh.elements[element].section];
            section.material.youngs_modulus()
        };
        let mut pulls: Vec<f64> = (model.cables.iter())
            .map(|cable| TIGHT * stiffness(cable))
            .collect();
        for _ in 0..ROUNDS {
            let solver = Self::with_pulls(model.clone(), &pulls)?;
            let solution = solver.solve(loads)?;
            let shorter = solver.openings(&solution).split_off(solver.rests.len());
            let found: Vec<f64> = (model.cables.iter().zip(&solver.cables))
                .zip(shorter.iter().zip(&solution.slack))
                .map(|((cable, size), (shorter, slack))| {
                    let pull = slack - stiffness(cable) * shorter / size.length;
                    pull.max(SLACK * stiffness(cable))
                })
                .collect();
            let most = found.iter().copied().fold(0.0, f64::max);
            let is_close = (found.iter().zip(&pulls)).all(|(a, b)| (a - b).abs() <= CLOSE * most);
            if is_close {
                return Ok(solver);
            }
            pulls = found;
        }
        Self::with_pulls(model, &pulls)
    }

    /// `pulls` has the stress with which each cable pulls.
    fn with_pulls(model: Model, pulls: &[f64]) -> Result<Self, FeaError> {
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
        let ties: Vec<Tie> = (model.all_ties().copied())
            .chain(rests.iter().map(|rest| rest.tie))
            .collect();
        if let Some(node) = find_loose_node(&model, &ties, &body_of) {
            return Err(FeaError::Unstable { node });
        }
        let (equations, unknowns) = number_equations(&model, &ties);
        let mut strands: Vec<Option<Strand>> = model.mesh.elements.iter().map(|_| None).collect();
        for (i, cable) in model.cables.iter().enumerate() {
            for &(element, along) in &cable.elements {
                let material = &model.sections[model.mesh.elements[element].section].material;
                strands[element] = Some(Strand {
                    cable: i,
                    fibres: Fibres::new(along, material.youngs_modulus()),
                    pull: pulls[i],
                });
            }
        }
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
            let k = element_stiffness(&model, i, strands[i].as_ref());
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
            cables: model.cables.iter().map(|c| Size::of(&model, c)).collect(),
            strands,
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
                let cables = solver.model.cables.iter().zip(&solver.cables);
                let cables = cables.map(|(cable, size)| {
                    let stiffness = size.stiffness(&solver.model, cable);
                    Hold {
                        soft: stiffness,
                        firm: stiffness * (1.0 + NO_FIRMER),
                    }
                });
                let holds = solver.rests.iter().map(hold).chain(cables).collect();
                solver.release = Release::new(holds, |i| {
                    let mut loads = Loads::new(&solver.model);
                    match i.checked_sub(solver.rests.len()) {
                        None => solver.part(&mut loads, &solver.rests[i], 1.0),
                        Some(cable) => solver.shorten(&mut loads, cable, 1.0),
                    }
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

    /// Adds forces that push a cable together as evenly as it would pull.
    fn shorten(&self, loads: &mut Loads, cable: usize, newtons: f64) {
        for (node, share) in self.stretching(cable) {
            for (force, share) in loads.nodal[node].iter_mut().zip(share) {
                *force -= newtons * share;
            }
        }
    }

    /// How much longer a cable gets for each movement of a node. Nodes come more than once.
    fn stretching(&self, cable: usize) -> impl Iterator<Item = (usize, Vec2)> {
        let Size { volume, length } = self.cables[cable];
        let elements = self.model.cables[cable].elements.iter();
        elements.flat_map(move |&(element, _)| {
            let strand = self.strands[element].as_ref();
            let [x, y] = strand.expect("it is in this cable").fibres.along;
            let corners = self.model.mesh.corners(element);
            let e = &self.model.mesh.elements[element];
            let thickness = self.model.sections[e.section].thickness;
            let mut sums = [[0.0; 2]; 8];
            for (at, weight) in gauss_3x3() {
                let (gradients, det) = gradients(&corners, at);
                let share = weight * det * thickness * length / volume;
                for (sum, [gx, gy]) in sums.iter_mut().zip(gradients) {
                    let along = share * (gx * x + gy * y);
                    sum[0] += along * x;
                    sum[1] += along * y;
                }
            }
            e.nodes.into_iter().zip(sums)
        })
    }

    /// How far each contact point has opened, or sunk in if negative. Then how much shorter each cable
    /// has become.
    fn openings(&self, solution: &Solution) -> Vec<f64> {
        let contacts = (self.rests.iter()).map(|Rest { tie, normal, .. }| {
            let [a, b] = [tie.a, tie.b].map(|at| self.displacement_at(solution, at));
            (a[0] - b[0]) * normal[0] + (a[1] - b[1]) * normal[1]
        });
        let cables = (0..self.cables.len()).map(|cable| {
            let longer = self.stretching(cable).map(|(node, share)| {
                let moved = solution.displacements[node];
                share[0] * moved[0] + share[1] * moved[1]
            });
            -longer.sum::<f64>()
        });
        contacts.chain(cables).collect()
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
    /// Fails if a part that only rests on others lifts off or tips over, or one that hangs from
    /// cables could only stay if they pushed.
    pub fn solve(&self, loads: &Loads) -> Result<Solution, FeaError> {
        let touching = self.solve_touching(loads);
        if self.rests.is_empty() && self.cables.is_empty() {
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
        let slack = &settled.apart[self.rests.len()..];
        for (cable, &newtons) in slack.iter().enumerate() {
            self.shorten(&mut loads, cable, newtons);
        }
        let solution = Solution {
            slack: (slack.iter().zip(&self.cables))
                .map(|(newtons, Size { volume, length })| newtons * length / volume)
                .collect(),
            ..self.solve_touching(&loads)
        };
        if let Some(node) = self.find_unheld_node(&settled, &solution) {
            return Err(FeaError::Unstable { node });
        }
        /// Where a cable is slack, moving further than this share of the size of the structure is no
        /// longer standing. It may be only the bending of cables that still holds it up.
        const FALLEN: f64 = 0.1;
        // Without cables, rounding can leave a loose part a hold that is next to nothing.
        let is_slack = settled.rests[self.rests.len()..].contains(&false);
        let size = self.size() * if is_slack { FALLEN } else { 1.0 };
        let far =
            |node: &usize| solution.displacements[*node][0].hypot(solution.displacements[*node][1]);
        let furthest = (0..solution.displacements.len()).max_by(|a, b| far(a).total_cmp(&far(b)));
        match furthest.filter(|node| far(node) > size) {
            Some(node) => Err(FeaError::Unstable { node }),
            None => Ok(solution),
        }
    }

    /// The diagonal of the box around the structure.
    fn size(&self) -> f64 {
        diagonal(self.model.mesh.nodes.iter().copied())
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
        let ties: Vec<Tie> = self.model.all_ties().copied().chain(still_rest).collect();
        find_loose_node(&self.model, &ties, &bodies_by_element(&self.model))
    }

    /// A node on a part that would be free to move without the cables that are slack, which still
    /// resist a little.
    fn find_unheld_node(&self, settled: &Settled, solution: &Solution) -> Option<usize> {
        /// What is smaller than this share of the structure, such as a pin where two slack cables
        /// cross, may hang from them.
        const SMALL: f64 = 0.1;
        /// But not if it moves by more than this share.
        const NEAR: f64 = 0.01;
        let (rests, are_taut) = settled.rests.split_at(self.rests.len());
        if are_taut.iter().all(|is_taut| *is_taut) {
            return None;
        }
        let still_rest = (self.rests.iter().zip(rests)).filter(|(_, rests)| **rests);
        let ties: Vec<Tie> = (self.model.all_ties().copied())
            .chain(still_rest.map(|(rest, _)| rest.tie))
            .collect();
        // What is joined to another part stays, because it may join that to a third.
        let mut stays = vec![true; self.model.mesh.elements.len()];
        for (cable, _) in (self.model.cables.iter().zip(are_taut)).filter(|(_, is_taut)| !**is_taut)
        {
            for &(element, _) in &cable.elements {
                stays[element] = false;
            }
        }
        for tie in &ties {
            stays[tie.a.element] = true;
            stays[tie.b.element] = true;
        }
        let mesh = &self.model.mesh;
        let matters = |solids: &[usize]| {
            let nodes = || solids.iter().flat_map(|&e| mesh.elements[e].nodes);
            let moved = |node: usize| {
                let [x, y] = solution.displacements[node];
                x.hypot(y)
            };
            diagonal(nodes().map(|n| mesh.nodes[n])) > SMALL * self.size()
                || nodes().any(|n| moved(n) > NEAR * self.size())
        };
        find_loose_solid(&self.model, &ties, &stays, matters)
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
            slack: vec![0.0; self.cables.len()],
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
            let k = element_stiffness(model, i, self.strands[i].as_ref());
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
        let pulls = (model.all_ties())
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
        let strains = self.gauss_strains(solution, element);
        let Some(Strand { fibres, .. }) = &self.strands[element] else {
            return strains.map(|strain| material.stress(strain));
        };
        let of_fibres = fibres.stress(self.pull(solution, element));
        strains.map(|strain| fibres.body().stress(strain).plus(of_fibres))
    }

    /// The stress in the fibres of an element, or zero if it is not in a cable.
    fn pull(&self, solution: &Solution, element: usize) -> f64 {
        let Some(Strand { cable, fibres, .. }) = &self.strands[element] else {
            return 0.0;
        };
        let corners = self.model.mesh.corners(element);
        let shares = GAUSS_2X2.map(|at| gradients(&corners, at).1);
        let strains = self.gauss_strains(solution, element);
        let stretch: f64 = (strains.iter().zip(shares))
            .map(|(strain, share)| share * fibres.stretch(*strain))
            .sum();
        fibres.taut() * stretch / shares.iter().sum::<f64>() + solution.slack[*cable]
    }

    fn gauss_strains(&self, solution: &Solution, element: usize) -> [Strain; 4] {
        let corners = self.model.mesh.corners(element);
        let moved = (self.model.mesh.elements[element].nodes).map(|n| solution.displacements[n]);
        GAUSS_2X2.map(|at| strain(&gradients(&corners, at).0, &moved))
    }
}

impl Size {
    fn of(model: &Model, cable: &Cable) -> Self {
        let elements = || cable.elements.iter().map(|&(element, _)| element);
        let volume = |element: usize| {
            let corners = model.mesh.corners(element);
            let thickness = model.sections[model.mesh.elements[element].section].thickness;
            let area = GAUSS_2X2.map(|at| gradients(&corners, at).1);
            area.iter().sum::<f64>() * thickness
        };
        let size = [0, 1].map(|c| {
            let along = || elements().flat_map(|e| model.mesh.corners(e)).map(|p| p[c]);
            along().fold(f64::MIN, f64::max) - along().fold(f64::MAX, f64::min)
        });
        Self {
            volume: elements().map(volume).sum(),
            length: size[0].hypot(size[1]),
        }
    }

    /// N/m
    fn stiffness(&self, model: &Model, cable: &Cable) -> f64 {
        let (element, _) = cable.elements[0];
        let section = model.sections[model.mesh.elements[element].section];
        section.material.youngs_modulus() * self.volume / (self.length * self.length)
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
fn element_stiffness(model: &Model, element: usize, strand: Option<&Strand>) -> [[f64; 16]; 16] {
    let fibres = strand.map(|strand| &strand.fibres);
    let section = model.sections[model.mesh.elements[element].section];
    let material = fibres.map_or(section.material, Fibres::body);
    // How fibres stretch with each movement, times the volume.
    let mut stretching = [0.0; 16];
    let mut whole = 0.0;
    let corners = model.mesh.corners(element);
    let mut k = [[0.0; 16]; 16];
    for (at, weight) in gauss_3x3() {
        let (g, det) = gradients(&corners, at);
        let volume = weight * det * section.thickness;
        whole += volume;
        // What pulls also pulls back what is moved sideways.
        if let Some(Strand { fibres, pull, .. }) = strand {
            let along = g.map(|[gx, gy]| gx * fibres.along[0] + gy * fibres.along[1]);
            for (a, ga) in along.iter().enumerate() {
                for (b, gb) in along.iter().enumerate() {
                    for c in [0, 1] {
                        k[2 * a + c][2 * b + c] += pull * ga * gb * volume;
                    }
                }
            }
        }
        for b in 0..16 {
            let mut unit = [[0.0; 2]; 8];
            unit[b / 2][b % 2] = 1.0;
            let e = strain(&g, &unit);
            stretching[b] += volume * fibres.map_or(0.0, |fibres| fibres.stretch(e));
            let s = material.stress(e);
            for (a, [gx, gy]) in g.iter().enumerate() {
                k[2 * a][b] += (gx * s.xx + gy * s.xy) * volume;
                k[2 * a + 1][b] += (gy * s.yy + gx * s.xy) * volume;
            }
        }
    }
    if let Some(fibres) = fibres {
        let stiffness = fibres.taut() / whole;
        for (row, a) in k.iter_mut().zip(stretching) {
            for (k, b) in row.iter_mut().zip(stretching) {
                *k += stiffness * a * b;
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

/// The diagonal of the box around some points.
fn diagonal(points: impl Iterator<Item = Vec2> + Clone) -> f64 {
    let size = [0, 1].map(|c| {
        let along = points.clone().map(|point| point[c]);
        along.clone().fold(f64::MIN, f64::max) - along.fold(f64::MAX, f64::min)
    });
    size[0].hypot(size[1])
}
