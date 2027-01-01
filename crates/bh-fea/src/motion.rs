//! Structures that move in time, any distance.
//!
//! Time advances in steps by the second-order backward difference formula. Each step finds the
//! new shape by Newton's method, keeping a factorised stiffness for as long as it still helps.
//! The reasons are in `docs/tech/collapse.md`.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::iter;

use crate::bond::most_used;
use crate::contact::{Follower, Push, Touch, TurningPush};
use crate::crack::Seams;
use crate::element::{GAUSS_2X2, LOCAL_NODES, extrapolation};
use crate::hold::Hold;
use crate::large_movement::{
    ENTRIES, Friction, LargeElement, NO_STRESS, Nodal, PerPoint, strain_at,
};
use crate::ldl::{Ldl, UpperColumns};
use crate::solver::{number_equations, tie_weights, weighted};
use crate::stability::{bodies_by_element, find_loose_node, unsupported_nodes};
use crate::{
    Axis, Contact, FeaError, Loads, MaterialPoint, Mesh, Model, Shearing, Spot, Stiffness, Strain,
    Stress, Tie, Vec2, Yielding, length,
};

/// A step ends when no node is thought to be further than this from its true place, as a share
/// of the size of its elements. That is about the error in strain, and concrete cracks at 1e-4.
const TOLERANCE: f64 = 1e-8;
/// Good enough instead, once something has fallen onto what holds it and `ROUGH_AFTER` factorisations
/// have not been enough. Thin parts that buckle as they land would take several times longer.
const ROUGH: f64 = 1e-4;
const ROUGH_AFTER: usize = 4;
/// Solving with a kept factorisation until this many more tries would be needed is cheaper than
/// making a new one.
const PATIENCE: f64 = 8.0;
/// Taking more ties than this out of a factorisation is slower than making a new one.
const MOST_TAKEN_OUT: usize = 8;
/// Factorisations to try before cutting the step in two.
const MAX_FACTORS: usize = 12;
/// A step may be cut in two this many times over.
const MAX_CUTS: u32 = 10;
/// The formula can lose stability if a step is longer than the last one by more than this.
const MAX_GROWTH: f64 = 2.0;
/// A change is shortened if it leaves more than this share of the force it was meant to balance,
/// the other way round.
const MOST_OVERSHOOT: f64 = 0.5;
/// Times to shorten one change. Each is close to exact unless much gives way at once.
const MAX_SHORTENINGS: usize = 8;
/// Tries at finding a shape at rest.
const REST_TRIES: usize = 30;
/// A try at that is slow if its change is more than this share of the one before.
const SLOW: f64 = 0.5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MotionError {
    /// The model or an input cannot be used.
    Model(FeaError),
    /// No shape at rest was found under these loads. Usually a part is loose, buckles or tears off, but
    /// extremely slender parts can also bend too far to follow in one go.
    NoRest,
    /// The next moment could not be found, however short the step.
    Stuck,
}

impl fmt::Display for MotionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Model(error) => error.fmt(f),
            Self::NoRest => f.write_str("no shape at rest was found under these loads"),
            Self::Stuck => f.write_str("the next moment could not be found"),
        }
    }
}

impl std::error::Error for MotionError {}

impl From<FeaError> for MotionError {
    fn from(error: FeaError) -> Self {
        Self::Model(error)
    }
}

/// A structure at one moment, and what is needed to find the next.
///
/// Unlike [`crate::Solver`], parts may be loose, turn over and fall. Ties pull along fixed
/// directions, so [`crate::Stiffness::along`] is only right while the parts it joins do not turn.
/// Contacts turn and slide with their parts.
pub struct Motion {
    model: Model,
    elements: Vec<LargeElement>,
    /// The speed of sound in each section, in m/s.
    sound: Vec<f64>,
    equations: Equations,
    /// Seconds. See [`Friction::time`].
    friction_time: f64,
    time: f64,
    now: State,
    before: State,
    /// How long ago `before` was, or `None` if speed has jumped since.
    last_step: Option<f64>,
    factor: Option<Factor>,
    pub(crate) seams: Seams,
    /// For each node, the one it was copied from when something broke, or itself.
    copied_from: Vec<usize>,
    /// One for each point of each contact, where it was at the end of the last step.
    followers: Vec<Follower>,
    /// On how many sides each follower presses in the factorisation.
    pressing: Vec<usize>,
    /// Whether that changed in the last step, other than on ground.
    is_landing: bool,
    /// What holds single nodes from outside, in the order of these nodes.
    holds: Vec<Hold>,
    work: Work,
}

#[derive(Debug, Clone, PartialEq)]
struct State {
    displacements: Vec<Vec2>,
    velocities: Vec<Vec2>,
    /// For each element, without friction.
    stresses: Vec<PerPoint<Stress>>,
}

/// How much solving has been done, for judging speed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Work {
    pub steps: usize,
    /// Tries at a new shape. Each needs the forces everywhere and one solve.
    pub iterations: usize,
    pub factorisations: usize,
}

struct Factor {
    ldl: Ldl,
    /// The rate it was made for.
    rate: f64,
    /// The displacements it was made for.
    at: Vec<Vec2>,
    /// What each follower that presses adds to it.
    touches: Vec<Vec<Stiffening>>,
}

/// Stiffness against one movement: this much for each unit that the equations add up to.
struct Stiffening {
    stiffness: f64,
    along: Vec<(usize, f64)>,
}

/// What stays the same within a step. A rate of change at the end of the step is `rate` times
/// the end value, plus a part known from the past.
struct Step<'a> {
    rate: f64,
    past_velocity: Vec<Vec2>,
    past_acceleration: Vec<Vec2>,
    past_stress_rate: Vec<PerPoint<Stress>>,
    loads: &'a Loads,
}

impl Motion {
    /// The structure before anything acts on it, at rest.
    ///
    /// `densities` has one entry for each of the model's sections, in kg/m³. Vibrations slower
    /// than `1 / friction_time` radians per second die away slowly, and faster ones quickly.
    pub fn new(model: Model, densities: &[f64], friction_time: f64) -> Result<Self, MotionError> {
        model.validate()?;
        if densities.len() != model.sections.len() {
            return Err(FeaError::MissingReference.into());
        }
        let usable = |v: f64| v.is_finite() && v >= 0.0;
        if !densities.iter().all(|&d| usable(d) && d > 0.0) || !usable(friction_time) {
            return Err(FeaError::InvalidNumber.into());
        }
        let mut elements = (model.mesh.elements.iter().enumerate())
            .map(|(i, e)| {
                LargeElement::new(
                    &model.mesh.corners(i),
                    &model.sections[e.section],
                    densities[e.section],
                )
            })
            .collect::<Vec<_>>();
        for &(element, along) in model.cables.iter().flat_map(|cable| &cable.elements) {
            elements[element].only_pull(along);
        }
        let still = State {
            displacements: vec![[0.0; 2]; model.mesh.nodes.len()],
            velocities: vec![[0.0; 2]; model.mesh.nodes.len()],
            stresses: vec![[NO_STRESS; 9]; model.mesh.elements.len()],
        };
        let followers = Follower::all(&model);
        Ok(Self {
            equations: Equations::new(
                &model,
                &elements,
                &soon_touching(&model, &followers, &still.displacements),
            ),
            pressing: vec![1; followers.len()],
            is_landing: false,
            holds: Vec::new(),
            followers,
            seams: Seams::new(&model.mesh),
            copied_from: (0..model.mesh.nodes.len()).collect(),
            sound: (model.sections.iter().zip(densities))
                .map(|(section, density)| (section.material.youngs_modulus() / density).sqrt())
                .collect(),
            model,
            elements,
            friction_time,
            time: 0.0,
            before: still.clone(),
            now: still,
            last_step: None,
            factor: None,
            work: Work::default(),
        })
    }

    /// Lets a section of the model give way before it breaks. Set this before anything moves.
    pub fn set_yielding(&mut self, section: usize, yielding: Yielding) -> Result<(), FeaError> {
        yielding.validate()?;
        for element in self.elements_of(section)? {
            (element.yielding, element.shearing) = (Some(yielding), None);
        }
        Ok(())
    }

    /// Lets a section of the model slide along itself, as ground does. Its material should be one
    /// [in plane strain](crate::IsotropicElastic::in_plane_strain), it cannot be a cable, and
    /// [`Motion::crack`] should get an infinite [strength](crate::Strength) for it. Set this before anything moves.
    pub fn set_shearing(&mut self, section: usize, shearing: Shearing) -> Result<(), FeaError> {
        shearing.validate()?;
        for element in self.elements_of(section)? {
            (element.yielding, element.shearing) = (None, Some(shearing));
        }
        Ok(())
    }

    /// Holds single nodes from outside from now on, in place of what held them so far. It is for what is
    /// not part of the model, such as ground that a falling part has come to lie on. There can be one for
    /// each node.
    pub fn set_holds(&mut self, mut holds: Vec<Hold>) -> Result<(), FeaError> {
        for hold in &holds {
            hold.validate(self.model.mesh.nodes.len())?;
        }
        holds.sort_by_key(|hold| hold.node);
        if holds.windows(2).any(|pair| pair[0].node == pair[1].node) {
            return Err(FeaError::InvalidNumber);
        }
        // A factorisation without them still leads to the right balance, in a few more tries. It is made
        // again once those get too many.
        self.holds = holds;
        Ok(())
    }

    fn elements_of(
        &mut self,
        section: usize,
    ) -> Result<impl Iterator<Item = &mut LargeElement>, FeaError> {
        if section >= self.model.sections.len() {
            return Err(FeaError::MissingReference);
        }
        Ok((self.elements.iter_mut())
            .zip(&self.model.mesh.elements)
            .filter(move |(_, e)| e.section == section)
            .map(|(element, _)| element))
    }

    /// How much an element has yielded for good near each of its corners, as a strain.
    pub(crate) fn stretch_at_corners(&self, element: usize) -> [f64; 4] {
        self.elements[element].stretch_at_corners()
    }

    /// How much ground has sheared for good at each node, averaged over the elements that meet there.
    /// 1 is a slide as wide as the band that slides is thick.
    pub fn slides(&self) -> Vec<f64> {
        let mut sums = vec![(0.0, 0.0); self.model.mesh.nodes.len()];
        for (element, e) in self.elements.iter().zip(&self.model.mesh.elements) {
            for (node, slid) in e.nodes.iter().zip(element.slid_at_nodes()) {
                sums[*node].0 += slid;
                sums[*node].1 += 1.0;
            }
        }
        (sums.into_iter())
            .map(|(sum, count): (f64, f64)| sum / count.max(1.0))
            .collect()
    }

    pub(crate) fn yielding(&self, element: usize) -> Option<Yielding> {
        self.elements[element].yielding
    }

    fn can_yield(&self) -> bool {
        self.elements.iter().any(LargeElement::can_yield)
    }

    pub fn model(&self) -> &Model {
        &self.model
    }

    /// Seconds since the start.
    pub fn time(&self) -> f64 {
        self.time
    }

    /// How far each node is from where it was built, in metres.
    pub fn displacements(&self) -> &[Vec2] {
        &self.now.displacements
    }

    /// m/s, for each node.
    pub fn velocities(&self) -> &[Vec2] {
        &self.now.velocities
    }

    /// Which node this one was when the structure had only `count` nodes, before some breaks.
    /// Breaks add nodes at the end and never change the numbers of the others.
    pub fn node_among_first(&self, count: usize, mut node: usize) -> usize {
        while node >= count {
            node = self.copied_from[node];
        }
        node
    }

    /// Number of unknown displacements.
    pub fn unknowns(&self) -> usize {
        self.equations.count
    }

    pub fn work(&self) -> Work {
        self.work
    }

    pub fn displacement_at(&self, at: MaterialPoint) -> Vec2 {
        self.model.mesh.value_at(&self.now.displacements, at)
    }

    pub fn velocity_at(&self, at: MaterialPoint) -> Vec2 {
        self.model.mesh.value_at(&self.now.velocities, at)
    }

    /// Stress at an element's eight nodes, from that element alone, without internal friction.
    /// The axes turn with the material.
    pub fn nodal_stresses(&self, element: usize) -> [Stress; 8] {
        let e = &self.model.mesh.elements[element];
        let nodes = self.model.mesh.corners(element);
        let moved = e.nodes.map(|n| self.now.displacements[n]);
        let sampled = self.elements[element].stresses_at(&nodes, &moved, GAUSS_2X2);
        let most = self.elements[element].most_stress();
        let most_shear = self.elements[element].most_shear();
        LOCAL_NODES.map(|at| {
            let stress = weighted(&sampled, extrapolation(at));
            if most.is_infinite() && most_shear.is_infinite() {
                return stress;
            }
            // Carried outwards from a part that has given way unevenly, it would be too high.
            let share = (most / stress.von_mises()).min(1.0);
            // Ground has no limit to how hard it is squeezed evenly.
            let shear_share = (most_shear / stress.most_shear()).min(1.0);
            let middle = f64::midpoint(stress.xx, stress.yy);
            let [xx, yy] = [stress.xx, stress.yy].map(|s| {
                share
                    * if shear_share < 1.0 {
                        middle + shear_share * (s - middle)
                    } else {
                        s
                    }
            });
            Stress {
                xx,
                yy,
                xy: share * shear_share * stress.xy,
            }
        })
    }

    /// Stress at each node, averaged over the elements that meet there.
    pub fn average_stresses(&self) -> Vec<Stress> {
        self.average_stresses_of(|_| true)
    }

    /// The same over some of the elements only, by index. It is zero at nodes that none of them have.
    pub fn average_stresses_of(&self, is_asked: impl Fn(usize) -> bool) -> Vec<Stress> {
        self.averages(is_asked, |element| self.nodal_stresses(element))
    }

    /// Strain at each node against the shape as built, averaged over those of the asked elements that
    /// meet there. What stays after giving way is part of it. The axes turn with the material.
    pub fn average_strains_of(&self, is_asked: impl Fn(usize) -> bool) -> Vec<Strain> {
        self.averages(is_asked, |element| {
            let nodes = self.model.mesh.corners(element);
            let moved =
                (self.model.mesh.elements[element].nodes).map(|n| self.now.displacements[n]);
            let sampled = GAUSS_2X2.map(|at| strain_at(&nodes, &moved, at));
            LOCAL_NODES.map(|at| weighted(&sampled, extrapolation(at)))
        })
    }

    fn averages<T>(
        &self,
        is_asked: impl Fn(usize) -> bool,
        of_element: impl Fn(usize) -> [T; 8],
    ) -> Vec<T>
    where
        T: Into<[f64; 3]> + From<[f64; 3]>,
    {
        let mut sums = vec![([0.0; 3], 0.0); self.model.mesh.nodes.len()];
        let elements = self.model.mesh.elements.iter().enumerate();
        for (i, e) in elements.filter(|(i, _)| is_asked(*i)) {
            for (node, value) in e.nodes.iter().zip(of_element(i)) {
                let (sum, count) = &mut sums[*node];
                for (sum, value) in sum.iter_mut().zip(value.into()) {
                    *sum += value;
                }
                *count += 1.0;
            }
        }
        (sums.into_iter())
            .map(|(sum, count)| sum.map(|v| v / f64::max(count, 1.0)).into())
            .collect()
    }

    /// Gives these elements their own copy of a node, held and moving as the first one is.
    /// Call [`Motion::reconnected`] once all copies are made.
    pub(crate) fn copy_node(&mut self, node: usize, elements: &[usize]) {
        let copy = self.model.mesh.nodes.len();
        for &e in elements {
            for n in &mut self.model.mesh.elements[e].nodes {
                if *n == node {
                    *n = copy;
                }
            }
        }
        self.copied_from.push(node);
        self.model.mesh.nodes.push(self.model.mesh.nodes[node]);
        let held: Vec<_> = (self.model.supports.iter())
            .filter(|(n, _)| *n == node)
            .map(|&(_, axis)| (copy, axis))
            .collect();
        self.model.supports.extend(held);
        for values in [
            &mut self.now.displacements,
            &mut self.now.velocities,
            &mut self.before.displacements,
            &mut self.before.velocities,
        ] {
            values.push(values[node]);
        }
    }

    /// Takes out the spots of each bond that have failed. The equations keep their order.
    pub(crate) fn take_out(&mut self, failed: &[Vec<bool>]) {
        let gone: Vec<Tie> = (self.model.bonds.iter().zip(failed))
            .flat_map(|(bond, failed)| bond.spots.iter().zip(failed))
            .filter_map(|(spot, fails)| fails.then_some(spot.tie))
            .collect();
        for (bond, failed) in self.model.bonds.iter_mut().zip(failed) {
            let mut failed = failed.iter();
            (bond.spots).retain(|_| !failed.next().expect("one for each spot"));
        }
        let stays = iter::repeat_n(true, self.model.ties.len())
            .chain(failed.iter().flatten().map(|fails| !fails));
        self.equations.keep_ties(stays);
        self.factor = (self.factor.take()).and_then(|factor| self.without(factor, &gone));
    }

    /// Takes ties out of a factorisation, if they are so few that this is faster than a new one.
    fn without(&self, mut factor: Factor, gone: &[Tie]) -> Option<Factor> {
        if gone.len() > MOST_TAKEN_OUT {
            return None;
        }
        for tie in gone {
            let weights = tie_weights(&self.model, tie.a, tie.b);
            for (stiffness, direction) in tie.stiffness.main() {
                if stiffness > 0.0 {
                    let along = self.equations.along(&weights, direction);
                    factor.ldl.add(-stiffness, &along)?;
                }
            }
        }
        Some(factor)
    }

    /// Prepares for the next step after the mesh or what holds it has changed.
    pub(crate) fn reconnected(&mut self) {
        let pairs = soon_touching(&self.model, &self.followers, &self.now.displacements);
        self.make_room(&pairs);
    }

    fn make_room(&mut self, pairs: &BTreeSet<(usize, usize)>) {
        self.equations = Equations::new(&self.model, &self.elements, pairs);
        self.factor = None;
    }

    /// Makes room in the matrix for pairs of elements that touch at `u`, if any has none.
    fn make_room_at(&mut self, u: &[Vec2]) -> bool {
        let pairs = touching(&self.model, &self.followers, u);
        let has_room = |pair| self.equations.contacts.contains_key(pair);
        if pairs.iter().all(has_room) {
            return false;
        }
        self.make_room(&soon_touching(&self.model, &self.followers, u));
        true
    }

    /// Moves the points of contacts along with their parts.
    fn follow(&mut self) {
        for follower in &mut self.followers {
            if let Some(touch) = (follower.touches(&self.model, &self.now.displacements)).next() {
                follower.place = touch.place;
            }
        }
    }

    /// What each contact point that presses does.
    pub fn pushes(&self) -> Vec<Push> {
        (self.followers.iter())
            .flat_map(|follower| follower.pushes(&self.model, &self.now.displacements))
            .collect()
    }

    /// The model's ties, and what its contacts would be if they also pulled.
    fn all_ties(&self) -> Vec<Tie> {
        let rests = (self.followers.iter()).filter_map(|f| {
            // One that has moved away holds nothing.
            f.touches(&self.model, &self.now.displacements)
                .find(presses)?;
            f.rest(&self.model, &self.now.displacements)
        });
        (self.model.all_ties().copied())
            .chain(rests.map(|rest| rest.tie))
            .collect()
    }

    /// Moves straight to where the structure stays at rest under these loads. Takes no time.
    ///
    /// Parts that nothing stops from turning are refused, even if they would hang still. So is a rest
    /// that would tear a bond. On an error, nothing has changed.
    pub fn rest(&mut self, loads: &Loads) -> Result<(), MotionError> {
        self.check(loads)?;
        if find_loose_node(
            &self.model,
            &self.all_ties(),
            &bodies_by_element(&self.model),
        )
        .is_some()
        {
            return Err(MotionError::NoRest);
        }
        let count = self.now.displacements.len();
        let step = Step {
            rate: 0.0,
            past_velocity: vec![[0.0; 2]; count],
            past_acceleration: vec![[0.0; 2]; count],
            past_stress_rate: vec![[NO_STRESS; 9]; self.elements.len()],
            loads,
        };
        // A slender part that bends far has to overshoot on its way, so that comes first.
        let before = self.pressing.clone();
        let mut found = self.find_rest(&step, false);
        if found.is_err() && self.can_yield() {
            found = self.find_rest(&step, true);
        }
        if found.is_err() {
            self.pressing = before;
        }
        found
    }

    fn find_rest(&mut self, step: &Step, shorten: bool) -> Result<(), MotionError> {
        let count = self.now.displacements.len();
        let mut u = self.now.displacements.clone();
        self.factor = None;
        let mut unbalanced = self.unbalanced(step, &u);
        // All points of contacts at first, because without them parts could seem loose.
        let all = vec![1; self.followers.len()];
        self.pressing.clone_from(&all);
        let mut last_size = f64::INFINITY;
        for _ in 0..REST_TRIES {
            if self.make_room_at(&u) {
                unbalanced = self.unbalanced(step, &u);
            }
            let ldl = match self.factorised(step, &u, false) {
                Ok(ldl) => ldl,
                Err(_) if self.pressing != all => {
                    self.pressing.clone_from(&all);
                    last_size = f64::INFINITY;
                    continue;
                }
                Err(_) => return Err(MotionError::NoRest),
            };
            let mut change = unbalanced.clone();
            ldl.solve_in_place(&mut change);
            self.work.factorisations += 1;
            self.work.iterations += 1;
            let size = self.apply(&change, &mut u);
            if !size.is_finite() {
                break;
            }
            // Newton's method squares the error, so the next change would be far smaller.
            let is_close = size <= TOLERANCE.sqrt() / 10.0;
            let pressing = self.pressing(&u);
            // Points that have come off hold nothing back. Counting them makes each change too small.
            let must_drop = is_close && pressing != self.pressing;
            if is_close && !must_drop {
                // Balance is not enough: a buckled column balances too, but pushes itself over.
                self.pressing = all;
                self.make_room_at(&u);
                self.factorised(step, &u, false)
                    .map_err(|_| MotionError::NoRest)?;
                if self.is_folded(&u)
                    || most_used(&self.model, &u)
                        .into_iter()
                        .any(|used| used > 1.0)
                {
                    return Err(MotionError::NoRest);
                }
                self.now = State {
                    stresses: self.settle(&u),
                    displacements: u,
                    velocities: vec![[0.0; 2]; count],
                };
                self.last_step = None;
                self.follow();
                return Ok(());
            }
            if must_drop || size > SLOW * last_size {
                self.pressing = pressing;
            }
            last_size = size;
            if shorten {
                self.shorten_if_too_far(step, &change, &mut u, &mut unbalanced);
            } else {
                unbalanced = self.unbalanced(step, &u);
            }
        }
        Err(MotionError::NoRest)
    }

    /// Like [`Motion::rest`], but parts that are not joined to any support, even through others,
    /// stay as they are while the rest settle. They start to fall with the next step.
    pub fn rest_except_loose(&mut self, loads: &Loads) -> Result<(), MotionError> {
        self.check(loads)?;
        let loose = unsupported_nodes(&self.model, &self.all_ties());
        if loose.is_empty() {
            return self.rest(loads);
        }
        let supports = self.model.supports.clone();
        let held = loose.iter().flat_map(|&n| [(n, Axis::X), (n, Axis::Y)]);
        self.model.supports.extend(held);
        self.reconnected();
        let result = self.rest(loads);
        self.model.supports = supports;
        self.reconnected();
        result
    }

    /// Moves on by `duration` seconds, with the loads there will be at the end of it.
    ///
    /// Use steps short enough to follow the movement that matters. This cuts a step up when it
    /// cannot solve it whole, or when it is much longer than the last, not when it is too long to
    /// be accurate. On an error, the structure stays at the last moment that could be found.
    pub fn step(&mut self, loads: &Loads, duration: f64) -> Result<(), MotionError> {
        self.check(loads)?;
        if !(duration.is_finite() && duration > 0.0) {
            return Err(FeaError::InvalidNumber.into());
        }
        let end = self.time + duration;
        self.step_in_parts(loads, duration, MAX_CUTS)?;
        // Many parts would add up to not quite the same.
        self.time = end;
        Ok(())
    }

    /// Splits off shorter parts first if this is much longer than the last step.
    fn step_in_parts(
        &mut self,
        loads: &Loads,
        duration: f64,
        cuts_left: u32,
    ) -> Result<(), MotionError> {
        // Kept exact when there is nothing to split off, because a factorisation is only good
        // for one length of step.
        let mut left = duration;
        while let Some(last) = self.last_step
            && left > MAX_GROWTH * last
        {
            // Never leaves a last part shorter than this one.
            let part = (MAX_GROWTH * last).min(left / 2.0);
            self.step_or_cut(loads, part, cuts_left)?;
            left -= part;
        }
        self.step_or_cut(loads, left, cuts_left)
    }

    fn step_or_cut(
        &mut self,
        loads: &Loads,
        duration: f64,
        cuts_left: u32,
    ) -> Result<(), MotionError> {
        if self.try_step(loads, duration) {
            self.follow();
            return Ok(());
        }
        let cuts_left = cuts_left.checked_sub(1).ok_or(MotionError::Stuck)?;
        self.step_in_parts(loads, duration / 2.0, cuts_left)?;
        self.step_in_parts(loads, duration / 2.0, cuts_left)
    }

    fn check(&self, loads: &Loads) -> Result<(), FeaError> {
        if loads.nodal.len() == self.now.displacements.len() {
            Ok(())
        } else {
            Err(FeaError::MissingReference)
        }
    }

    /// Returns whether it worked. If not, only the kept factorisation has changed.
    fn try_step(&mut self, loads: &Loads, duration: f64) -> bool {
        // The backward difference formula for steps of different lengths. With no history,
        // `ratio` is zero, which leaves the backward Euler method.
        let ratio = self.last_step.map_or(0.0, |last| duration / last);
        let rate = (1.0 + 2.0 * ratio) / (1.0 + ratio) / duration;
        let now = -(1.0 + ratio) / duration;
        let before = ratio * ratio / (1.0 + ratio) / duration;
        let past = |a: &[Vec2], b: &[Vec2]| -> Vec<Vec2> {
            a.iter()
                .zip(b)
                .map(|(a, b)| [0, 1].map(|c| now * a[c] + before * b[c]))
                .collect()
        };
        let past_velocity = past(&self.now.displacements, &self.before.displacements);
        let past_speed_change = past(&self.now.velocities, &self.before.velocities);
        let past_acceleration = (past_velocity.iter().zip(&past_speed_change))
            .map(|(v, a)| [0, 1].map(|c| rate * v[c] + a[c]))
            .collect();
        let step = Step {
            rate,
            past_velocity,
            past_acceleration,
            past_stress_rate: self.past_stress_rate(now, before),
            loads,
        };
        // Going straight on would stretch a part that turns, so the guess curves as before.
        let curve = self
            .last_step
            .map_or(0.0, |last| 0.5 * duration * duration / last);
        let guess = (self.now.displacements.iter())
            .zip(&self.now.velocities)
            .zip(&self.before.velocities)
            .map(|((u, v), before)| {
                [0, 1].map(|c| u[c] + duration * v[c] + curve * (v[c] - before[c]))
            })
            .collect();
        let Some(displacements) = self.find_balance(&step, guess) else {
            return false;
        };
        let velocities: Vec<Vec2> = (displacements.iter().zip(&step.past_velocity))
            .map(|(u, past)| [0, 1].map(|c| rate * u[c] + past[c]))
            .collect();
        if self.is_folded(&displacements) || self.is_false(&velocities) {
            return false;
        }
        let stresses = self.settle(&displacements);
        self.before = std::mem::replace(
            &mut self.now,
            State {
                stresses,
                displacements,
                velocities,
            },
        );
        self.last_step = Some(duration);
        self.time += duration;
        self.work.steps += 1;
        true
    }

    /// Whether ground would be inside out anywhere.
    fn is_folded(&self, u: &[Vec2]) -> bool {
        (self.elements.iter().zip(&self.model.mesh.elements))
            .any(|(element, e)| element.is_folded(&e.nodes.map(|n| u[n])))
    }

    /// Whether a balance is one that nothing could have reached, such as with parts pushed through
    /// each other. A hit or a break changes speeds by the share of the speed of sound that the
    /// material is strained by, so by far less than this.
    fn is_false(&self, velocities: &[Vec2]) -> bool {
        const STRAIN: f64 = 0.05;
        if self.followers.is_empty() {
            return false;
        }
        (self.model.mesh.elements.iter()).any(|element| {
            let sound = self.sound[element.section];
            element.nodes.iter().any(|&n| {
                let [new, old] = [velocities[n], self.now.velocities[n]];
                length([new[0] - old[0], new[1] - old[1]]) > STRAIN * sound
            })
        })
    }

    /// Makes the yielding in a new shape final, and returns the stress it leaves.
    fn settle(&mut self, u: &[Vec2]) -> Vec<PerPoint<Stress>> {
        (self.elements.iter_mut().zip(&self.model.mesh.elements))
            .map(|(element, e)| {
                let (stresses, lasting) = element.settle(&e.nodes.map(|n| u[n]));
                element.lasting = lasting;
                stresses
            })
            .collect()
    }

    fn past_stress_rate(&self, now: f64, before: f64) -> Vec<PerPoint<Stress>> {
        (self.now.stresses.iter().zip(&self.before.stresses))
            .map(|(a, b)| {
                std::array::from_fn(|i| Stress {
                    xx: now * a[i].xx + before * b[i].xx,
                    yy: now * a[i].yy + before * b[i].yy,
                    xy: now * a[i].xy + before * b[i].xy,
                })
            })
            .collect()
    }

    /// The displacements at which all forces balance, starting from a guess.
    fn find_balance(&mut self, step: &Step, guess: Vec<Vec2>) -> Option<Vec<Vec2>> {
        if self.factor.as_ref().is_some_and(|f| f.rate != step.rate) {
            self.factor = None;
        }
        let mut u = guess.clone();
        let mut factors_left = MAX_FACTORS;
        let mut last_size: Option<f64> = None;
        // The guess is off by more than most points are pressed in, so which of them press comes from
        // the last step first. Until that has led to a first answer, they also pull.
        let mut is_guess = step.rate > 0.0 && !self.followers.is_empty();
        let mut unbalanced = if is_guess {
            // Even a small turn since then would leave the pulls far from balance, and a part that is
            // landing is about to turn. Ground slides rather than turns, and does so all the time.
            let mesh = &self.model.mesh;
            let is_ground = |i: usize| self.elements[i].shearing.is_some();
            let has_turned = |f: &Factor| has_turned(mesh, is_ground, &f.at, &u);
            if self.is_landing || self.factor.as_ref().is_some_and(has_turned) {
                self.factor = None;
            }
            self.unbalanced_if(step, &u, Some(&self.pressing))
        } else {
            self.unbalanced(step, &u)
        };
        self.is_landing = false;
        loop {
            let pressing = if is_guess {
                self.pressing.clone()
            } else {
                self.pressing(&u)
            };
            if pressing != self.pressing {
                // What comes to rest on something is suddenly far stiffer, and the other way round.
                let before = std::mem::replace(&mut self.pressing, pressing);
                last_size = None;
                self.factor = if self.only_gentle_changed(&before) {
                    // Counts as a new one, so that it cannot go to and fro forever.
                    factors_left = factors_left.checked_sub(1)?;
                    (self.factor.take()).and_then(|f| self.press_again(f, &before, &u))
                } else {
                    self.is_landing = true;
                    None
                };
            }
            let factor = match self.factor.take() {
                Some(factor) => factor,
                None => {
                    factors_left = factors_left.checked_sub(1)?;
                    last_size = None;
                    if self.make_room_at(&u) {
                        // The equations have a new order.
                        let pressing = is_guess.then_some(&self.pressing[..]);
                        unbalanced = self.unbalanced_if(step, &u, pressing);
                    }
                    let ldl = (self.factorised(step, &u, false))
                        .or_else(|_| self.factorised(step, &u, true))
                        .ok()?;
                    self.work.factorisations += 1;
                    Factor {
                        ldl,
                        rate: step.rate,
                        at: u.clone(),
                        touches: (0..self.followers.len())
                            .map(|i| self.stiffening(i, &u))
                            .collect(),
                    }
                }
            };
            let mut change = unbalanced.clone();
            factor.ldl.solve_in_place(&mut change);
            self.work.iterations += 1;
            let size = self.apply(&change, &mut u);
            if std::mem::take(&mut is_guess) && size.is_finite() {
                unbalanced = self.unbalanced(step, &u);
                self.factor = Some(factor);
                continue;
            }
            let shrink = last_size.map(|last| size / last);
            if !size.is_finite() || shrink.is_some_and(|s| s >= 1.0) {
                if factors_left == MAX_FACTORS {
                    // The kept factorisation is for a part turned another way, and has spoiled
                    // the guess.
                    u.clone_from(&guess);
                } else if !size.is_finite() {
                    return None;
                }
                unbalanced = self.unbalanced(step, &u);
                continue;
            }
            let is_rough = !self.holds.is_empty() && MAX_FACTORS - factors_left > ROUGH_AFTER;
            if size <= if is_rough { ROUGH } else { TOLERANCE } {
                self.factor = Some(factor);
                return Some(u);
            }
            let mut keep = true;
            // Each change is about `shrink` times the one before, so the rest add up to this.
            if let Some(shrink) = shrink {
                if size * shrink / (1.0 - shrink) <= TOLERANCE {
                    self.factor = Some(factor);
                    return Some(u);
                }
                let tries_left = (TOLERANCE / size).ln() / shrink.ln();
                keep = tries_left <= PATIENCE;
            }
            if self.shorten_if_too_far(step, &change, &mut u, &mut unbalanced) {
                // Something began or stopped giving way, so the stiffness is out of date.
                last_size = None;
                continue;
            }
            if keep {
                self.factor = Some(factor);
            }
            last_size = Some(size);
        }
    }

    /// Brings `unbalanced` up to date after `change` was added to `u`. If that went well past the
    /// balance along the way, takes back a part of it first and returns true.
    ///
    /// Material that is giving way is about a hundred times softer than when it springs back, so
    /// a change that takes one for the other can be that much too large. The same goes for parts that
    /// begin or stop to touch. Nothing else is shortened.
    fn shorten_if_too_far(
        &self,
        step: &Step,
        change: &[f64],
        u: &mut [Vec2],
        unbalanced: &mut Vec<f64>,
    ) -> bool {
        let along = |force: &[f64]| force.iter().zip(change).map(|(f, c)| f * c).sum::<f64>();
        let before = along(unbalanced);
        let is_sudden =
            self.can_yield() || !self.model.cables.is_empty() || !self.followers.is_empty();
        let mut share = 1.0;
        for _ in 0..MAX_SHORTENINGS {
            *unbalanced = self.unbalanced(step, u);
            let left = along(unbalanced) / before;
            if !is_sudden || left.is_nan() || left >= -MOST_OVERSHOOT {
                break;
            }
            // Where a straight line from the start reaches zero.
            let shorter = share / (1.0 - left);
            let back: Vec<f64> = change.iter().map(|c| c * (shorter - share)).collect();
            self.apply(&back, u);
            share = shorter;
        }
        share < 1.0
    }

    /// Adds a change to the displacements. Returns its largest size next to an element's.
    fn apply(&self, change: &[f64], u: &mut [Vec2]) -> f64 {
        let mut largest = 0.0f64;
        for ((u, equations), size) in u
            .iter_mut()
            .zip(&self.equations.of_node)
            .zip(&self.equations.element_size)
        {
            for (u, equation) in u.iter_mut().zip(equations) {
                if let Some(i) = equation {
                    *u += change[*i];
                    let share = change[*i].abs() / size;
                    // `max` would skip NaN.
                    if share.is_nan() {
                        return f64::NAN;
                    }
                    largest = largest.max(share);
                }
            }
        }
        largest
    }

    fn friction<'a>(&self, step: &'a Step, element: usize) -> Friction<'a> {
        Friction {
            time: self.friction_time,
            rate: step.rate,
            past: &step.past_stress_rate[element],
        }
    }

    /// Those that a spring keeps from turning, which is only while everything comes to rest.
    fn held_rollers(&self, step: &Step) -> &[usize] {
        if step.rate == 0.0 {
            &self.model.rollers
        } else {
            &[]
        }
    }

    /// Loads, less what is needed to hold the shape and to speed it up.
    fn unbalanced(&self, step: &Step, u: &[Vec2]) -> Vec<f64> {
        self.unbalanced_if(step, u, None)
    }

    /// The same if as many sides press as `pressing` says, even if they would have to pull.
    fn unbalanced_if(&self, step: &Step, u: &[Vec2], pressing: Option<&[usize]>) -> Vec<f64> {
        let mut force = step.loads.nodal.clone();
        let square = step.rate * step.rate;
        for (i, (element, e)) in (self.elements.iter())
            .zip(&self.model.mesh.elements)
            .enumerate()
        {
            let moved = e.nodes.map(|n| u[n]);
            let held = element.force(&moved, self.friction(step, i));
            let acceleration: Nodal = std::array::from_fn(|a| {
                let past = step.past_acceleration[e.nodes[a]];
                [0, 1].map(|c| square * moved[a][c] + past[c])
            });
            for ((node, held), mass) in e.nodes.iter().zip(held).zip(&element.mass) {
                let mut inertia = [0.0; 2];
                for (m, [x, y]) in mass.iter().zip(&acceleration) {
                    inertia[0] += m * x;
                    inertia[1] += m * y;
                }
                for c in 0..2 {
                    force[*node][c] -= held[c] + inertia[c];
                }
            }
        }
        for &roller in self.held_rollers(step) {
            let nodes = self.model.mesh.elements[roller].nodes;
            let (turn, stiffness) = self.model.turning(roller);
            let turned: f64 = (0..16).map(|i| turn[i] * u[nodes[i / 2]][i % 2]).sum();
            for (i, turn) in turn.into_iter().enumerate() {
                force[nodes[i / 2]][i % 2] -= stiffness * turned * turn;
            }
        }
        for tie in self.model.all_ties() {
            let weights = tie_weights(&self.model, tie.a, tie.b);
            let mut gap = [0.0; 2];
            for (node, weight) in weights {
                gap[0] += weight * u[node][0];
                gap[1] += weight * u[node][1];
            }
            let pull = tie.stiffness.rows().map(|[x, y]| x * gap[0] + y * gap[1]);
            for (node, weight) in weights {
                force[node][0] -= weight * pull[0];
                force[node][1] -= weight * pull[1];
            }
        }
        let pushes = (self.followers.iter().enumerate()).flat_map(|(i, follower)| {
            let stiffness = follower.stiffness(&self.model);
            self.touches_if(i, u, pressing)
                .map(move |touch| touch.push(stiffness))
        });
        for push in pushes {
            for (node, weight) in tie_weights(&self.model, push.at[0], push.at[1]) {
                for c in [0, 1] {
                    force[node][c] += weight * push.force[c];
                }
            }
        }
        for hold in &self.holds {
            let [at, moved] = [self.model.mesh.nodes[hold.node], u[hold.node]];
            let past = step.past_velocity[hold.node];
            let pull = hold.force(
                [0, 1].map(|c| at[c] + moved[c]),
                [0, 1].map(|c| step.rate * moved[c] + past[c]),
            );
            for c in [0, 1] {
                force[hold.node][c] += pull[c];
            }
        }
        let mut unbalanced = vec![0.0; self.equations.count];
        for (equations, force) in self.equations.of_node.iter().zip(&force) {
            for (equation, f) in equations.iter().zip(force) {
                if let Some(i) = equation {
                    unbalanced[*i] = *f;
                }
            }
        }
        unbalanced
    }

    /// Whether all followers that press differently than `before` rest on ground that slides, or are part
    /// of it, or are at a bond that still holds. Such ground is soft and gives way slowly, and a bond
    /// keeps its parts from hitting each other, so points there come and go often and hardly matter.
    /// Anything else that lands is stopped so suddenly that only a new factorisation finds the right
    /// balance.
    fn only_gentle_changed(&self, before: &[usize]) -> bool {
        let is_ground = |element: usize| self.elements[element].shearing.is_some();
        (self.followers.iter().zip(&self.pressing).zip(before))
            .filter(|((_, now), before)| now != before)
            .all(|((follower, _), _)| {
                let contact = &self.model.contacts[follower.contact];
                let point = contact.points[follower.point].element;
                is_ground(point)
                    || is_ground(contact.line[0].0)
                    || is_bonded(&self.model, point, contact)
            })
    }

    /// Brings a factorisation up to date with which followers press, if that is all that changed since
    /// they pressed as in `before`. It takes far less time than making a new one.
    fn press_again(&self, mut factor: Factor, before: &[usize], u: &[Vec2]) -> Option<Factor> {
        for (i, (now, before)) in self.pressing.iter().zip(before).enumerate() {
            if now == before {
                continue;
            }
            let has_room = |touch: Touch| {
                let pair = (touch.point.element, touch.on.element);
                self.equations.contacts.contains_key(&pair)
            };
            if !(self.touches_if(i, u, Some(&self.pressing))).all(has_room) {
                return None;
            }
            let after = self.stiffening(i, u);
            // Adding first keeps it stiff enough all along.
            for Stiffening { stiffness, along } in &after {
                factor.ldl.add(*stiffness, along)?;
            }
            for Stiffening { stiffness, along } in &factor.touches[i] {
                factor.ldl.add(-stiffness, along)?;
            }
            factor.touches[i] = after;
        }
        Some(factor)
    }

    /// What a follower adds to the stiffness where it presses, but for how its push turns.
    fn stiffening(&self, follower: usize, u: &[Vec2]) -> Vec<Stiffening> {
        let stiffness = self.followers[follower].stiffness(&self.model);
        self.touches_if(follower, u, Some(&self.pressing))
            .map(|touch| Stiffening {
                stiffness,
                along: self.equations.along(
                    &tie_weights(&self.model, touch.point, touch.on),
                    touch.normal,
                ),
            })
            .collect()
    }

    fn factorised(&self, step: &Step, u: &[Vec2], only_stiffening: bool) -> Result<Ldl, usize> {
        Ldl::new(&self.matrix(step, u, only_stiffening))
    }

    /// How the unbalanced force falls with each displacement.
    fn matrix(&self, step: &Step, u: &[Vec2], only_stiffening: bool) -> UpperColumns {
        let mut matrix = self.equations.ties.clone();
        let square = step.rate * step.rate;
        for (i, ((element, e), places)) in (self.elements.iter())
            .zip(&self.model.mesh.elements)
            .zip(&self.equations.places)
            .enumerate()
        {
            let moved = e.nodes.map(|n| u[n]);
            let k = element.stiffness(&moved, self.friction(step, i), only_stiffening);
            for (((p, q), place), k) in pairs().zip(places).zip(k) {
                if *place != HELD {
                    let mass = if p % 2 == q % 2 {
                        square * element.mass[p / 2][q / 2]
                    } else {
                        0.0
                    };
                    matrix.values[*place as usize] += k + mass;
                }
            }
        }
        for hold in &self.holds {
            for (resistance, direction) in hold.resistance(step.rate) {
                let along = self.equations.along(&[(hold.node, 1.0)], direction);
                for &(row, by_row) in &along {
                    for &(column, by_column) in along.iter().filter(|(column, _)| row <= *column) {
                        matrix.add_at(row, column, resistance * by_row * by_column);
                    }
                }
            }
        }
        for &roller in self.held_rollers(step) {
            let (turn, stiffness) = self.model.turning(roller);
            for ((p, q), place) in pairs().zip(&self.equations.places[roller]) {
                if *place != HELD {
                    matrix.values[*place as usize] += stiffness * turn[p] * turn[q];
                }
            }
        }
        let touches = (self.followers.iter().enumerate()).flat_map(|(i, follower)| {
            let stiffness = follower.stiffness(&self.model);
            self.touches_if(i, u, Some(&self.pressing))
                .map(move |touch| (touch, stiffness))
        });
        for (touch, stiffness) in touches {
            let pair = (touch.point.element, touch.on.element);
            let places = &self.equations.contacts[&pair];
            let weights = tie_weights(&self.model, touch.point, touch.on);
            let push = -touch.gap * stiffness;
            let turning = (touch.turning_push(&weights)).filter(|_| !only_stiffening && push > 0.0);
            let stiffness = Stiffness::along(touch.normal, stiffness).rows();
            for (&place, (p, q)) in places.iter().zip(tied_pairs()) {
                if place != HELD {
                    matrix.values[place as usize] +=
                        weights[p / 2].1 * weights[q / 2].1 * stiffness[p % 2][q % 2];
                    if let Some(TurningPush {
                        slides,
                        turns,
                        bend,
                    }) = &turning
                    {
                        let turned = slides[p] * turns[q] + turns[p] * slides[q];
                        matrix.values[place as usize] +=
                            push * (turned + bend * slides[p] * slides[q]);
                    }
                }
            }
        }
        matrix
    }

    /// Where a follower touches: on as many sides as `pressing` says, or else where it presses.
    fn touches_if(
        &self,
        follower: usize,
        u: &[Vec2],
        pressing: Option<&[usize]>,
    ) -> impl Iterator<Item = Touch> + use<> {
        let count = pressing.map(|pressing| pressing[follower]);
        (self.followers[follower].touches(&self.model, u))
            .filter(move |touch| count.is_some() || presses(touch))
            .take(count.unwrap_or(usize::MAX))
    }

    /// On how many sides each follower presses, or is just about to.
    fn pressing(&self, u: &[Vec2]) -> Vec<usize> {
        (self.followers.iter())
            .map(|f| f.touches(&self.model, u).filter(presses).count())
            .collect()
    }
}

/// Whether a bond still holds an element to the part whose line a contact follows.
fn is_bonded(model: &Model, element: usize, contact: &Contact) -> bool {
    (model.bonds.iter().flat_map(|bond| &bond.spots)).any(
        |Spot {
             tie: Tie { a, b, .. },
             ..
         }| {
            let other = match element {
                _ if a.element == element => b.element,
                _ if b.element == element => a.element,
                _ => return false,
            };
            contact.line.iter().any(|&(e, _)| e == other)
        },
    )
}

/// Counts what only just touches, so that a part at rest on another is held from the start.
fn presses(touch: &Touch) -> bool {
    /// Metres. Only rounding.
    const NONE: f64 = 1e-10;
    touch.gap <= NONE
}

/// The pairs of elements that push each other, or would if they came closer.
fn touching(
    model: &Model,
    followers: &[Follower],
    displacements: &[Vec2],
) -> BTreeSet<(usize, usize)> {
    (followers.iter())
        .flat_map(|follower| follower.touches(model, displacements))
        .map(|touch| (touch.point.element, touch.on.element))
        .collect()
}

/// Those, and the ones that points are about to slide on to. Every new pair needs new equations, which
/// take longer than many steps.
fn soon_touching(
    model: &Model,
    followers: &[Follower],
    displacements: &[Vec2],
) -> BTreeSet<(usize, usize)> {
    let mut pairs = touching(model, followers, displacements);
    pairs.extend((followers.iter()).flat_map(|follower| {
        let point = model.contacts[follower.contact].points[follower.point].element;
        (follower.next_elements(model, displacements)).map(move |on| (point, on))
    }));
    pairs
}

/// The movements each entry of the stiffness between two elements is between: those of the first
/// element, then of the second.
fn tied_pairs() -> impl Iterator<Item = (usize, usize)> + Clone {
    (0..32).flat_map(|q| (0..32).map(move |p| (p, q)))
}

/// The movements each entry of an element's stiffness is between.
fn pairs() -> impl Iterator<Item = (usize, usize)> + Clone {
    (0..16).flat_map(|q| (0..=q).map(move |p| (p, q)))
}

/// Marks an entry left out because a support holds the node.
const HELD: u32 = u32::MAX;

/// The layout of the matrix, which depends on what is connected but not on its shape.
struct Equations {
    of_node: Vec<[Option<usize>; 2]>,
    count: usize,
    /// The whole matrix, with only the ties filled in.
    ties: UpperColumns,
    /// What each tie adds to it, and where.
    of_ties: Vec<Vec<(usize, f64)>>,
    /// Where each entry of each element's stiffness goes.
    places: Vec<[u32; ENTRIES]>,
    /// Where each entry of the stiffness between two elements that may push each other goes.
    /// Marked as held where the other half of the matrix has it.
    contacts: BTreeMap<(usize, usize), Vec<u32>>,
    /// The size of the smallest element at each node.
    element_size: Vec<f64>,
}

impl Equations {
    /// `touching` are the pairs of elements that contacts may push apart.
    fn new(model: &Model, elements: &[LargeElement], touching: &BTreeSet<(usize, usize)>) -> Self {
        let links = touching.iter().map(|&(a, b)| {
            let [a, b] = [a, b].map(|element| MaterialPoint {
                element,
                local: [0.0; 2],
            });
            let stiffness = Stiffness::uniform(0.0);
            Tie { a, b, stiffness }
        });
        let ties: Vec<Tie> = model.all_ties().copied().chain(links).collect();
        let (of_node, count) = number_equations(model, &ties);
        let mut entries = Vec::new();
        for e in &model.mesh.elements {
            let equation = |p: usize| of_node[e.nodes[p / 2]][p % 2];
            entries.extend(pairs().filter_map(|(p, q)| {
                let (a, b) = (equation(p)?, equation(q)?);
                Some((a.min(b), a.max(b)))
            }));
        }
        let from_elements = entries.len();
        let mut tie_values = Vec::new();
        for tie in model.all_ties() {
            let mut values = Vec::new();
            let weights = tie_weights(model, tie.a, tie.b);
            for (a, wa) in weights {
                for (b, wb) in weights {
                    for (i, row) in tie.stiffness.rows().iter().enumerate() {
                        for (j, k) in row.iter().enumerate() {
                            if let (Some(row), Some(column)) = (of_node[a][i], of_node[b][j])
                                && row <= column
                                && *k != 0.0
                            {
                                entries.push((row, column));
                                values.push(wa * wb * k);
                            }
                        }
                    }
                }
            }
            tie_values.push(values);
        }
        let from_ties = entries.len();
        let equations = &of_node;
        let between = |&(a, b): &(usize, usize)| {
            let nodes = [model.mesh.elements[a].nodes, model.mesh.elements[b].nodes].concat();
            tied_pairs().map(move |(p, q)| {
                let (row, column) = (
                    equations[nodes[p / 2]][p % 2]?,
                    equations[nodes[q / 2]][q % 2]?,
                );
                (row <= column).then_some((row, column))
            })
        };
        entries.extend(touching.iter().flat_map(between).flatten());
        let (ties, places) = UpperColumns::zeros(count, entries.iter().copied());
        let mut next = places[from_elements..from_ties].iter();
        let of_ties = (tie_values.into_iter())
            .map(|values| {
                (values.into_iter())
                    .map(|value| (*next.next().expect("one for each value"), value))
                    .collect()
            })
            .collect();
        let mut next = places[from_ties..].iter();
        let contacts = (touching.iter())
            .map(|pair| {
                let places = between(pair)
                    .map(|entry| entry.map_or(HELD, |_| *next.next().expect("one each") as u32))
                    .collect();
                (*pair, places)
            })
            .collect();
        let mut next = places[..from_elements].iter();
        let places = (model.mesh.elements.iter())
            .map(|e| {
                let held = |p: usize| of_node[e.nodes[p / 2]][p % 2].is_none();
                let mut places = [HELD; ENTRIES];
                for (place, (p, q)) in places.iter_mut().zip(pairs()) {
                    if !held(p) && !held(q) {
                        *place = *next.next().expect("one for each entry") as u32;
                    }
                }
                places
            })
            .collect();
        let mut element_size = vec![f64::INFINITY; model.mesh.nodes.len()];
        for (e, element) in model.mesh.elements.iter().zip(elements) {
            for n in e.nodes {
                element_size[n] = element_size[n].min(element.size);
            }
        }
        let mut equations = Self {
            of_node,
            count,
            ties,
            of_ties,
            places,
            contacts,
            element_size,
        };
        equations.fill_in_ties();
        equations
    }

    fn fill_in_ties(&mut self) {
        self.ties.values.fill(0.0);
        for &(place, value) in self.of_ties.iter().flatten() {
            self.ties.values[place] += value;
        }
    }

    /// Leaves out ties for which `stays` is false. Their places in the matrix remain.
    fn keep_ties(&mut self, mut stays: impl Iterator<Item = bool>) {
        self.of_ties
            .retain(|_| stays.next().expect("one for each tie"));
        self.fill_in_ties();
    }

    /// How far each unknown moves the two ends of a tie apart, in one direction.
    fn along(&self, weights: &[(usize, f64)], direction: Vec2) -> Vec<(usize, f64)> {
        (weights.iter())
            .flat_map(|&(node, weight)| {
                [0, 1].map(|c| self.of_node[node][c].map(|e| (e, weight * direction[c])))
            })
            .flatten()
            .collect()
    }
}

/// Whether any element has turned so far between two sets of displacements that contacts push another
/// way.
fn has_turned(
    mesh: &Mesh,
    is_ground: impl Fn(usize) -> bool,
    before: &[Vec2],
    after: &[Vec2],
) -> bool {
    /// In radians. More than a standing structure turns in a step, and less than a falling part.
    const LEAST: f64 = 1e-3;
    (mesh.elements.iter().enumerate()).any(|(i, element)| {
        if is_ground(i) {
            return false;
        }
        let across = |u: &[Vec2]| {
            let [a, b] = [0, 2].map(|i| element.nodes[i]);
            [0, 1].map(|c| mesh.nodes[b][c] + u[b][c] - mesh.nodes[a][c] - u[a][c])
        };
        let ([x, y], [to_x, to_y]) = (across(before), across(after));
        (x * to_y - y * to_x).abs() > LEAST * (x * to_x + y * to_y)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Bond, Contact, IsotropicElastic, Section, Side};

    #[test]
    fn a_factorisation_without_some_ties_solves_as_a_new_one() {
        // Two bars that lie over each other, with bolts in all they share.
        let (along, spots) = (6, 3);
        let bar = || Mesh::mapped(along, 2, 0, |s, t| [6.0 * s, t]);
        let mut mesh = bar();
        let (_, second) = mesh.append(&bar());
        let tie = |element: usize, x: f64, stiffness: Stiffness| Spot {
            tie: Tie {
                a: MaterialPoint {
                    element,
                    local: [x, 0.3],
                },
                b: MaterialPoint {
                    element: second + element,
                    local: [x, 0.3],
                },
                stiffness,
            },
            facing: None,
        };
        let bond = Bond {
            spots: (0..spots * second)
                .map(|i| {
                    let x = (i % spots) as f64 - 1.0;
                    let slanted = Stiffness::along([0.6, 0.8], 3.0);
                    let stiffness = if i % 2 == 0 {
                        Stiffness::uniform(2.0)
                    } else {
                        slanted
                    };
                    tie(i / spots, 0.7 * x, stiffness)
                })
                .collect(),
            limit: 1.0,
        };
        let count = bond.spots.len();
        // Held in one direction only here and there, where equations have fewer neighbours.
        for (every, axis) in [
            (1000, Axis::X),
            (2, Axis::X),
            (3, Axis::X),
            (5, Axis::X),
            (3, Axis::Y),
        ] {
            let model = Model {
                supports: (0..mesh.nodes.len())
                    .step_by(every)
                    .map(|n| (n, axis))
                    .collect(),
                mesh: mesh.clone(),
                sections: vec![Section {
                    material: IsotropicElastic::new(1.0, 0.3).unwrap(),
                    thickness: 1.0,
                }],
                ties: vec![],
                contacts: vec![],
                rollers: vec![],
                bonds: vec![bond.clone()],
                cables: vec![],
            };
            for first in 0..count - MOST_TAKEN_OUT {
                let mut motion = Motion::new(model.clone(), &[1.0], 0.0).unwrap();
                let u = vec![[0.0; 2]; motion.model.mesh.nodes.len()];
                let step = Step {
                    rate: 1.0,
                    past_velocity: u.clone(),
                    past_acceleration: u.clone(),
                    past_stress_rate: motion.past_stress_rate(0.0, 0.0),
                    loads: &Loads::new(&motion.model),
                };
                let fail = |motion: &mut Motion, most: usize| {
                    motion.factor = Some(Factor {
                        ldl: motion.factorised(&step, &u, false).unwrap(),
                        rate: 1.0,
                        at: u.clone(),
                        touches: vec![],
                    });
                    let left = motion.model.bonds[0].spots.len();
                    let range = first..first + most;
                    motion.take_out(&[(0..left).map(|i| range.contains(&i)).collect()]);
                };
                fail(&mut motion, if first % 2 == 0 { 1 } else { MOST_TAKEN_OUT });
                let kept = motion.factor.take().unwrap().ldl;
                let new = motion.factorised(&step, &u, false).unwrap();
                let mut found: Vec<f64> = (0..motion.equations.count)
                    .map(|i| (1.7 * i as f64).sin())
                    .collect();
                let mut expected = found.clone();
                kept.solve_in_place(&mut found);
                new.solve_in_place(&mut expected);
                let largest = expected.iter().fold(0.0f64, |most, x| most.max(x.abs()));
                for (a, b) in found.iter().zip(&expected) {
                    assert!(
                        (a - b).abs() < 1e-9 * largest,
                        "{every} {axis:?} {first}: {a} {b}"
                    );
                }
                if first + MOST_TAKEN_OUT < motion.model.bonds[0].spots.len() {
                    fail(&mut motion, MOST_TAKEN_OUT + 1);
                    assert!(motion.factor.is_none());
                }
            }
        }
    }

    #[test]
    fn the_stiffness_of_a_push_on_a_curved_side_is_how_its_force_changes() {
        // A block that has sunk into a bump, and slid a little down its side.
        let mut mesh = Mesh::mapped(1, 1, 0, |s, t| {
            let x = 2.0 * s - 1.0;
            [x, t * (1.0 - 0.3 * x * x) - 1.0]
        });
        let (_, block) = mesh.append(&Mesh::mapped(1, 1, 0, |s, t| [s, t]));
        let section = Section {
            material: IsotropicElastic::new(1.0, 0.0).unwrap(),
            thickness: 1.0,
        };
        let model = Model {
            supports: (0..mesh.nodes.len())
                .filter(|&n| mesh.nodes[n][1] == -1.0)
                .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
                .collect(),
            mesh,
            sections: vec![section],
            ties: vec![],
            contacts: vec![Contact {
                points: [-0.5, 0.5]
                    .map(|s| MaterialPoint {
                        element: block,
                        local: [s, -1.0],
                    })
                    .to_vec(),
                line: vec![(0, Side::Top)],
                is_closed: false,
                stiffness: 1.0,
            }],
            rollers: vec![],
            bonds: vec![],
            cables: vec![],
        };
        let mut motion = Motion::new(model, &[1.0], 0.0).unwrap();
        let elements = &motion.model.mesh.elements;
        let mut u = vec![[0.0; 2]; motion.model.mesh.nodes.len()];
        for node in elements[block].nodes {
            u[node] = [0.05, -0.15];
        }
        motion.make_room_at(&u);
        motion.pressing = motion.pressing(&u);
        assert_eq!(motion.pressing, [1, 1]);
        let step = Step {
            rate: 1.0,
            past_velocity: vec![[0.0; 2]; u.len()],
            past_acceleration: vec![[0.0; 2]; u.len()],
            past_stress_rate: motion.past_stress_rate(0.0, 0.0),
            loads: &Loads::new(&motion.model),
        };
        // A move of every node another way. What is left is from how deep it has sunk in, squared.
        let count = motion.unbalanced(&step, &u).len();
        let way: Vec<f64> = (0..count).map(|i| (1.7 * i as f64).sin()).collect();
        let force = |share: f64| {
            let mut u = u.clone();
            let change: Vec<f64> = way.iter().map(|w| w * share).collect();
            motion.apply(&change, &mut u);
            motion.unbalanced(&step, &u)
        };
        let mut found: Vec<f64> = (force(-1e-6).iter().zip(force(1e-6)))
            .map(|(before, after)| (before - after) / 2e-6)
            .collect();
        let ldl = Ldl::new(&motion.matrix(&step, &u, false)).unwrap();
        ldl.solve_in_place(&mut found);
        let off = (found.iter().zip(&way)).fold(0.0f64, |most, (a, b)| most.max((a - b).abs()));
        assert!(off < 0.02, "{off}");

        // The block is held by nothing but the bump, so it finds no rest, and nothing has changed.
        let mut loads = Loads::new(&motion.model);
        loads.body(&motion.model, |_| [0.0, 1.0]).unwrap();
        motion.pressing = vec![0, 1];
        assert_eq!(motion.rest(&loads), Err(MotionError::NoRest));
        assert_eq!(motion.pressing, [0, 1]);
    }
}
