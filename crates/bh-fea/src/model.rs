use crate::{Contact, FeaError, IsotropicElastic, Mesh, Vec2};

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
}

impl Model {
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
        for tie in &self.ties {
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
        self.contacts.iter().try_for_each(|c| c.validate(self))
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
