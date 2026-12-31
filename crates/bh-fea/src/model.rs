use crate::element::gradients;
use crate::{Bond, Contact, FeaError, IsotropicElastic, Mesh, Vec2};

/// What an element is made of and how deep it is, out of the plane.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Section {
    pub material: IsotropicElastic,
    pub thickness: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Axis {
    X,
    Y,
}

/// A position that moves with the material: an element and its local coordinates, in [-1, 1] inside
/// of it. A point just outside moves as if the element went on to there.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MaterialPoint {
    pub element: usize,
    pub local: Vec2,
}

impl MaterialPoint {
    /// How far outside of its element a point can be, in local coordinates.
    pub const BEYOND: f64 = 0.3;
}

/// A spring between two points, usually where two separate meshes overlap.
///
/// The force on `a` is `stiffness` times how far `b` has moved relative to `a`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tie {
    pub a: MaterialPoint,
    pub b: MaterialPoint,
    pub stiffness: Stiffness,
}

impl Tie {
    /// The force it applies to `a` once its ends have moved this far. `b` gets the opposite.
    pub fn pull(&self, a: Vec2, b: Vec2) -> Vec2 {
        (self.stiffness.rows()).map(|[kx, ky]| kx * (b[0] - a[0]) + ky * (b[1] - a[1]))
    }
}

/// A spring's symmetric stiffness matrix, in N/m.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stiffness {
    pub xx: f64,
    pub xy: f64,
    pub yy: f64,
}

impl Stiffness {
    /// Holds equally in every direction.
    pub fn uniform(k: f64) -> Self {
        Self {
            xx: k,
            xy: 0.0,
            yy: k,
        }
    }

    /// Holds along a unit direction and slides freely across it.
    pub fn along([x, y]: Vec2, k: f64) -> Self {
        Self {
            xx: k * x * x,
            xy: k * x * y,
            yy: k * y * y,
        }
    }

    pub(crate) fn rows(self) -> [Vec2; 2] {
        [[self.xx, self.xy], [self.xy, self.yy]]
    }

    /// The two directions at right angles that together make up all of it, each with how stiff it is
    /// that way.
    pub(crate) fn main(self) -> [(f64, Vec2); 2] {
        let Self { xx, xy, yy } = self;
        let (sin, cos) = (0.5 * (2.0 * xy).atan2(xx - yy)).sin_cos();
        let (middle, half) = (f64::midpoint(xx, yy), ((xx - yy) / 2.0).hypot(xy));
        [(middle + half, [cos, sin]), (middle - half, [-sin, cos])]
    }
}

/// A stretch of elements that only pull, such as a cable from one joint to the next. Pushed, they go
/// slack. Give each stretch between things that hold it its own, because a [`crate::Solver`] has it
/// all go slack at once.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Cable {
    /// Each with the direction in which it pulls, of any length.
    pub elements: Vec<(usize, Vec2)>,
}

/// Everything about a structure except its loads.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Model {
    pub mesh: Mesh,
    pub sections: Vec<Section>,
    /// Nodes held still along an axis.
    pub supports: Vec<(usize, Axis)>,
    pub ties: Vec<Tie>,
    pub contacts: Vec<Contact>,
    /// An element of each part that may be free to turn on the spot, such as a circle that
    /// everything slides around. A structure at rest needs an answer for how far it turned, so
    /// there it is held against turning by a soft spring. That takes no load, as nothing turns it.
    pub rollers: Vec<usize>,
    /// Ties that only hold so much.
    pub bonds: Vec<Bond>,
    /// No element is in more than one.
    pub cables: Vec<Cable>,
}

impl Model {
    /// Its own, and those of what is still left of its bonds.
    pub fn all_ties(&self) -> impl Iterator<Item = &Tie> {
        let of_bonds = self.bonds.iter().flat_map(|bond| &bond.spots);
        self.ties.iter().chain(of_bonds.map(|spot| &spot.tie))
    }

    pub(crate) fn validate(&self) -> Result<(), FeaError> {
        let Mesh { nodes, elements } = &self.mesh;
        let thickness_ok = |s: &Section| s.thickness.is_finite() && s.thickness > 0.0;
        if !(nodes.iter().flatten().all(|c| c.is_finite())
            && self.sections.iter().all(thickness_ok))
        {
            return Err(FeaError::InvalidNumber);
        }
        let mut used = vec![false; nodes.len()];
        for (i, e) in elements.iter().enumerate() {
            if e.section >= self.sections.len() {
                return Err(FeaError::MissingReference);
            }
            for n in e.nodes {
                *used.get_mut(n).ok_or(FeaError::MissingReference)? = true;
            }
            if self.mesh.is_inverted(i) {
                return Err(FeaError::InvertedElement { element: i });
            }
        }
        if let Some(node) = used.iter().position(|u| !u) {
            return Err(FeaError::UnusedNode { node });
        }
        if self.supports.iter().any(|&(n, _)| n >= nodes.len()) {
            return Err(FeaError::MissingReference);
        }
        for tie in self.all_ties() {
            self.check_point(tie.a)?;
            self.check_point(tie.b)?;
            let Stiffness { xx, xy, yy } = tie.stiffness;
            // Never pushing apart, or the structure could gain energy.
            let usable = [xx, xy, yy].iter().all(|k| k.is_finite())
                && xx >= 0.0
                && yy >= 0.0
                && xy * xy <= xx * yy * (1.0 + 1e-9);
            if !usable {
                return Err(FeaError::InvalidNumber);
            }
        }
        if self
            .rollers
            .iter()
            .any(|&element| element >= elements.len())
        {
            return Err(FeaError::MissingReference);
        }
        self.check_cables()?;
        self.check_bonds()?;
        self.contacts.iter().try_for_each(|c| c.validate(self))
    }

    fn check_cables(&self) -> Result<(), FeaError> {
        // An empty one has no stiffness to go slack with.
        if self.cables.iter().any(|cable| cable.elements.is_empty()) {
            return Err(FeaError::MissingReference);
        }
        let mut is_cable = vec![false; self.mesh.elements.len()];
        for &(element, [x, y]) in self.cables.iter().flat_map(|cable| &cable.elements) {
            let length = x.hypot(y);
            if !(length.is_finite() && length > 0.0) {
                return Err(FeaError::InvalidNumber);
            }
            let known = is_cable.get_mut(element);
            if std::mem::replace(known.ok_or(FeaError::MissingReference)?, true) {
                return Err(FeaError::InvalidNumber);
            }
        }
        Ok(())
    }

    /// How much an element turns for each movement of its nodes, x and y in turn, and the newton
    /// metres that hold it back for each radian if it is a roller.
    pub(crate) fn turning(&self, element: usize) -> ([f64; 16], f64) {
        /// Far too little to matter, and enough not to be lost to rounding.
        const SOFT: f64 = 1e-3;
        let section = self.sections[self.mesh.elements[element].section];
        let (gradients, quarter) = gradients(&self.mesh.corners(element), [0.0, 0.0]);
        let volume = 4.0 * quarter * section.thickness;
        let turn = std::array::from_fn(|i| {
            let [x, y] = gradients[i / 2];
            if i % 2 == 0 { -y / 2.0 } else { x / 2.0 }
        });
        (turn, SOFT * section.material.youngs_modulus() * volume)
    }

    pub(crate) fn check_point(&self, point: MaterialPoint) -> Result<(), FeaError> {
        if point.element >= self.mesh.elements.len() {
            return Err(FeaError::MissingReference);
        }
        if point
            .local
            .iter()
            .all(|c| c.abs() <= 1.0 + MaterialPoint::BEYOND)
        {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_directions_make_up_a_stiffness() {
        let slanted = Stiffness {
            xx: 5.0,
            xy: -2.0,
            yy: 1.5,
        };
        for k in [
            slanted,
            Stiffness::uniform(3.0),
            Stiffness::along([0.6, 0.8], 7.0),
        ] {
            let [(a, first), (b, second)] = k.main();
            let [one, other] = [Stiffness::along(first, a), Stiffness::along(second, b)];
            for (sum, expected) in [
                (one.xx + other.xx, k.xx),
                (one.xy + other.xy, k.xy),
                (one.yy + other.yy, k.yy),
            ] {
                assert!((sum - expected).abs() < 1e-12, "{sum} not {expected}");
            }
        }
    }
}
