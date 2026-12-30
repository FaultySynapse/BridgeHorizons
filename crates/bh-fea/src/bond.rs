//! Glue, bolts and anything else that holds two parts together until it is pulled too far.
//!
//! A bond is many separate spots. Each that lets go passes its load on to those around it, so a
//! joint can hold, peel from one end, or fail all at once.

use crate::element::gradients;
use crate::motion::Motion;
use crate::{FeaError, Mesh, Model, Solution, Solver, Tie, Vec2};

/// The spots that are pulled at least this share as hard as the worst one let go along with it.
/// Below 1, so that an even pull does not open a joint from wherever rounding is worst.
const TOGETHER: f64 = 0.9;

/// What holds two parts together at one joint.
#[derive(Debug, Clone, PartialEq)]
pub struct Bond {
    /// Those that still hold.
    pub spots: Vec<Spot>,
    /// How far the two ends of a spot can be apart, in metres, before it lets go for good. Its
    /// strength over its stiffness.
    pub limit: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Spot {
    /// Its two ends are at the same place as built.
    pub tie: Tie,
    /// Where the two parts lie against each other, the direction as built from the part of the
    /// tie's `b` to that of its `a`. Pressing them together then does not break the bond. A unit
    /// vector.
    pub facing: Option<Vec2>,
}

impl Bond {
    pub(crate) fn is_usable(&self) -> bool {
        let is_unit =
            |spot: &Spot| (spot.facing).is_none_or(|[x, y]| (x.hypot(y) - 1.0).abs() < 1e-6);
        self.limit.is_finite() && self.limit > 0.0 && self.spots.iter().all(is_unit)
    }

    /// How much of what it can take each spot takes, where 1 is the limit.
    fn uses(&self, mesh: &Mesh, displacements: &[Vec2]) -> impl Iterator<Item = f64> {
        (self.spots.iter()).map(move |spot| spot.opening(mesh, displacements) / self.limit)
    }

    /// The greatest of those. None are left once it has let go everywhere, and then it is 0.
    fn most_used(&self, mesh: &Mesh, displacements: &[Vec2]) -> f64 {
        self.uses(mesh, displacements).fold(0.0, f64::max)
    }
}

impl Spot {
    /// How far its ends have come apart.
    fn opening(&self, mesh: &Mesh, displacements: &[Vec2]) -> f64 {
        let Tie { a, b, .. } = self.tie;
        let [to_a, to_b] = [a, b].map(|at| mesh.value_at(displacements, at));
        let apart = [to_a[0] - to_b[0], to_a[1] - to_b[1]];
        let all = apart[0].hypot(apart[1]);
        let Some([x, y]) = self.facing else {
            return all;
        };
        // The surface of the part that `b` is on may have turned a long way.
        let element = mesh.elements[b.element];
        let (gradients, _) = gradients(&mesh.corners(b.element), b.local);
        let mut moved = [[0.0; 2]; 2];
        for ([gx, gy], node) in gradients.iter().zip(element.nodes) {
            for (row, u) in moved.iter_mut().zip(displacements[node]) {
                row[0] += gx * u;
                row[1] += gy * u;
            }
        }
        let [[xx, xy], [yx, yy]] = moved;
        let turned = [(1.0 + yy) * x - yx * y, (1.0 + xx) * y - xy * x];
        let length = turned[0].hypot(turned[1]);
        let outwards = (apart[0] * turned[0] + apart[1] * turned[1]) / length;
        if outwards >= 0.0 {
            all
        } else {
            (all * all - outwards * outwards).max(0.0).sqrt()
        }
    }
}

/// That of each of the model's bonds.
pub(crate) fn most_used(model: &Model, displacements: &[Vec2]) -> Vec<f64> {
    (model.bonds.iter())
        .map(|bond| bond.most_used(&model.mesh, displacements))
        .collect()
}

impl Solver {
    /// How much of what it can take each of the model's bonds takes at its worst spot.
    /// 1 is the limit. Nothing lets go in a still picture, so it can be more.
    pub fn bonds_used(&self, solution: &Solution) -> Vec<f64> {
        most_used(self.model(), &solution.displacements)
    }
}

impl Motion {
    /// How much of what it can take each of the model's bonds takes at its worst spot, or 0 if
    /// nothing of it is left. 1 is the limit.
    pub fn bonds_used(&self) -> Vec<f64> {
        most_used(self.model(), self.displacements())
    }

    /// Lets go of every bond where it is pulled too far, at its worst spots. Returns how many
    /// spots let go. Call it after each step, so that what is left can take over first.
    pub fn let_go(&mut self) -> usize {
        let model = self.model();
        let failed: Vec<Vec<bool>> = (model.bonds.iter())
            .map(|bond| {
                let uses: Vec<f64> = bond.uses(&model.mesh, self.displacements()).collect();
                let worst = uses.iter().copied().fold(0.0, f64::max);
                let limit = (TOGETHER * worst).max(1.0);
                uses.into_iter().map(|used| used >= limit).collect()
            })
            .collect();
        let count = failed.iter().flatten().filter(|&&fails| fails).count();
        if count > 0 {
            self.take_out(&failed);
        }
        count
    }
}

impl Model {
    pub(crate) fn check_bonds(&self) -> Result<(), FeaError> {
        if self.bonds.iter().all(Bond::is_usable) {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }
}
