//! Breaking a mesh apart where the material cannot take the stress.
//!
//! Cracks run between elements. No element is ever removed, so mass is kept, and a
//! [`crate::MaterialPoint`] stays valid whatever breaks around it.

use std::collections::BTreeMap;

use crate::motion::Motion;
use crate::stability::bodies_by_element;
use crate::{Element, FeaError, Mesh, Stress, Vec2};

/// The most stress a material can take, both positive, in pascals. Infinity never breaks.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Strength {
    pub tension: f64,
    pub compression: f64,
}

/// A crack may run at up to about 53° from square to the pull or push. Where lines between
/// elements cross at right angles, there is always one within 45°. This is the cosine.
const MOST_SLANT: f64 = 0.6;

/// Stretched material only breaks while it carries this share of the stress at which it gives way.
/// Below 1, because stress is averaged at a node.
const STILL_STRAINED: f64 = 0.9;

/// A side shared by two elements.
#[derive(Debug, Clone, Copy)]
struct Seam {
    elements: [usize; 2],
    /// Its number in each element: 0 is the bottom, then anticlockwise.
    sides: [usize; 2],
    /// Square to it, before any loading.
    normal: Vec2,
}

/// Where a mesh can still crack.
pub(crate) struct Seams {
    whole: Vec<Seam>,
}

impl Seams {
    pub fn new(mesh: &Mesh) -> Self {
        let mut open: BTreeMap<(usize, usize), (usize, usize)> = BTreeMap::new();
        let mut whole = Vec::new();
        for (i, e) in mesh.elements.iter().enumerate() {
            for side in 0..4 {
                let (a, b) = ends(e, side);
                let key = (a.min(b), a.max(b));
                let Some((other, other_side)) = open.insert(key, (i, side)) else {
                    continue;
                };
                let (p, q) = (mesh.nodes[a], mesh.nodes[b]);
                let along = [q[0] - p[0], q[1] - p[1]];
                let length = along[0].hypot(along[1]);
                whole.push(Seam {
                    elements: [other, i],
                    sides: [other_side, side],
                    normal: [along[1] / length, -along[0] / length],
                });
            }
        }
        Self { whole }
    }

    fn at_node<'a>(
        &'a self,
        mesh: &'a Mesh,
        node: usize,
    ) -> impl Iterator<Item = (usize, &'a Seam)> {
        self.whole.iter().enumerate().filter(move |(_, seam)| {
            side_nodes(&mesh.elements[seam.elements[0]], seam.sides[0]).contains(&node)
        })
    }

    /// The seam at a node that a pull or push in this direction acts on most squarely. There is
    /// none if the seams there all run along it, or the corner belongs to one element.
    fn most_square_to(&self, direction: Vec2, mesh: &Mesh, node: usize) -> Option<usize> {
        let square =
            |seam: &Seam| (seam.normal[0] * direction[0] + seam.normal[1] * direction[1]).abs();
        self.at_node(mesh, node)
            .max_by(|a, b| square(a.1).total_cmp(&square(b.1)))
            .filter(|(_, seam)| square(seam) >= MOST_SLANT)
            .map(|(i, _)| i)
    }
}

fn ends(element: &Element, side: usize) -> (usize, usize) {
    (element.nodes[side], element.nodes[(side + 1) % 4])
}

/// The two ends of a side, then its middle.
fn side_nodes(element: &Element, side: usize) -> [usize; 3] {
    let (a, b) = ends(element, side);
    [a, b, element.nodes[side + 4]]
}

impl Strength {
    fn is_usable(&self) -> bool {
        self.tension > 0.0 && self.compression > 0.0
    }

    /// How much of its strength the strongest pull and push of a stress use. 1 is the limit. Each is
    /// judged alone.
    fn uses(&self, stress: Stress) -> [f64; 2] {
        let middle = (stress.xx + stress.yy) / 2.0;
        let radius = stress.most_shear();
        let pull = (middle + radius).max(0.0) / self.tension;
        let push = (radius - middle).max(0.0) / self.compression;
        [pull, push]
    }

    /// The direction of the one that uses the most.
    fn direction(&self, stress: Stress) -> Vec2 {
        let half_gap = (stress.xx - stress.yy) / 2.0;
        let (s, c) = (stress.xy.atan2(half_gap) / 2.0).sin_cos();
        let [pull, push] = self.uses(stress);
        if pull >= push { [c, s] } else { [-s, c] }
    }
}

impl Motion {
    /// Starts or lengthens a crack in every separate piece that is overloaded somewhere, at its
    /// most overloaded place, by the length of one element side. Returns how many sides broke.
    ///
    /// Call it after each step. One place at a time lets a break relieve the rest of its piece.
    /// If anything broke there are new nodes, so [`crate::Loads`] must be made again.
    ///
    /// `strengths` has one entry for each of the model's sections. One that yields breaks when it
    /// has stretched too far instead, and its strength only tells which way the crack runs.
    pub fn crack(&mut self, strengths: &[Strength]) -> Result<usize, FeaError> {
        self.crack_unless(strengths, |_| false)
    }

    /// The same, but elements stay whole if `is_spared` says so.
    pub fn crack_unless(
        &mut self,
        strengths: &[Strength],
        is_spared: impl Fn(usize) -> bool,
    ) -> Result<usize, FeaError> {
        if strengths.len() != self.model().sections.len() {
            return Err(FeaError::MissingReference);
        }
        if !strengths.iter().all(Strength::is_usable) {
            return Err(FeaError::InvalidNumber);
        }
        // Leaving out what never breaks, such as the ground, saves working out its stress.
        let can_break = |i: usize| {
            let Strength {
                tension,
                compression,
            } = strengths[self.model().mesh.elements[i].section];
            tension.is_finite() || compression.is_finite() || self.yielding(i).is_some()
        };
        let can_break = |i: usize| can_break(i) && !is_spared(i);
        let stresses = self.average_stresses_of(can_break);
        let mesh = &self.model().mesh;
        let mut overloaded: Vec<(f64, usize, usize)> = Vec::new();
        let stretches = self.average_stretches();
        for (i, e) in (mesh.elements.iter().enumerate()).filter(|(i, _)| can_break(*i)) {
            for &node in &e.nodes[..4] {
                let strength = &strengths[e.section];
                let [pull, push] = strength.uses(stresses[node]);
                let mut used = pull.max(push);
                if let Some(yielding) = self.yielding(i) {
                    // The stretch stays when the pull is gone, and must not break it then.
                    let strained = stresses[node].von_mises() >= STILL_STRAINED * yielding.stress;
                    used = if strained {
                        stretches[node] / yielding.stretch
                    } else {
                        0.0
                    };
                }
                if used >= 1.0
                    && let direction = strength.direction(stresses[node])
                    && let Some(seam) = self.seams.most_square_to(direction, mesh, node)
                {
                    overloaded.push((used, i, seam));
                }
            }
        }
        if overloaded.is_empty() {
            return Ok(0);
        }
        let body_of = bodies_by_element(self.model());
        let mut worst: BTreeMap<usize, (f64, usize)> = BTreeMap::new();
        for (used, element, seam) in overloaded {
            let place = worst.entry(body_of[element]).or_insert((used, seam));
            if used > place.0 {
                *place = (used, seam);
            }
        }
        let mut broken: Vec<usize> = worst.into_values().map(|(_, seam)| seam).collect();
        broken.sort_unstable();
        for &seam in broken.iter().rev() {
            let seam = self.seams.whole.swap_remove(seam);
            self.part(seam);
        }
        self.reconnected();
        Ok(broken.len())
    }

    /// How much the material has yielded near each corner node, averaged over its elements.
    fn average_stretches(&self) -> Vec<f64> {
        let mesh = &self.model().mesh;
        let mut sums = vec![(0.0, 0.0); mesh.nodes.len()];
        for (i, e) in mesh.elements.iter().enumerate() {
            for (node, stretch) in e.nodes.iter().zip(self.stretch_at_corners(i)) {
                sums[*node].0 += stretch;
                sums[*node].1 += 1.0;
            }
        }
        (sums.into_iter())
            .map(|(sum, count): (f64, f64)| sum / count.max(1.0))
            .collect()
    }

    /// Gives nodes on a broken side to the elements they are still joined to, making copies.
    fn part(&mut self, seam: Seam) {
        let element = &self.model().mesh.elements[seam.elements[0]];
        for node in side_nodes(element, seam.sides[0]) {
            let mesh = &self.model().mesh;
            let around: Vec<usize> = (0..mesh.elements.len())
                .filter(|&e| mesh.elements[e].nodes.contains(&node))
                .collect();
            let links: Vec<[usize; 2]> = (self.seams.at_node(mesh, node))
                .map(|(_, s)| s.elements)
                .collect();
            let mut left = around;
            let mut first = true;
            while let Some(start) = left.pop() {
                let mut group = vec![start];
                let mut next = 0;
                while next < group.len() {
                    for link in &links {
                        for (a, b) in [(link[0], link[1]), (link[1], link[0])] {
                            if a == group[next]
                                && let Some(at) = left.iter().position(|&e| e == b)
                            {
                                group.push(left.swap_remove(at));
                            }
                        }
                    }
                    next += 1;
                }
                if !std::mem::take(&mut first) {
                    self.copy_node(node, &group);
                }
            }
        }
    }
}
