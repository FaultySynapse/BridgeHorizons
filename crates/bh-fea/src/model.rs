use crate::element::{GAUSS_2X2, LOCAL_NODES, determinant, jacobian};
use crate::{FeaError, IsotropicElastic, Mesh, Vec2};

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

/// A position that moves with the material: an element and its local coordinates in [-1, 1].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MaterialPoint {
    pub element: usize,
    pub local: Vec2,
}

/// A spring between two points, usually where two separate meshes overlap.
///
/// The force on `a` is `stiffness` times how far `b` has moved relative to `a`. Stiffness is a
/// symmetric matrix in N/m, so a tie can hold in both directions or only in one.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tie {
    pub a: MaterialPoint,
    pub b: MaterialPoint,
    pub stiffness: [Vec2; 2],
}

/// Everything about a structure except its loads.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Model {
    pub mesh: Mesh,
    pub sections: Vec<Section>,
    /// Nodes held still along an axis.
    pub supports: Vec<(usize, Axis)>,
    pub ties: Vec<Tie>,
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
            let corners = self.mesh.corners(i);
            if GAUSS_2X2
                .iter()
                .chain(&LOCAL_NODES)
                .any(|at| determinant(jacobian(&corners, *at)) <= 0.0)
            {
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
            let [[xx, xy], [yx, yy]] = tie.stiffness;
            // Symmetric and never pushing apart, or the structure could gain energy.
            let usable = [xx, xy, yy].iter().all(|k| k.is_finite())
                && xy == yx
                && xx >= 0.0
                && yy >= 0.0
                && xy * xy <= xx * yy * (1.0 + 1e-9);
            if !usable {
                return Err(FeaError::InvalidNumber);
            }
        }
        Ok(())
    }

    pub(crate) fn check_point(&self, point: MaterialPoint) -> Result<(), FeaError> {
        if point.element >= self.mesh.elements.len() {
            return Err(FeaError::MissingReference);
        }
        // Allow rounding from whoever located the point.
        if point.local.iter().all(|c| c.abs() <= 1.0 + 1e-6) {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }
}
