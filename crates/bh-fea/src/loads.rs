use crate::element::{GAUSS_2X2, GAUSS_3, Side, gradients, jacobian, shape};
use crate::{FeaError, MaterialPoint, Model, Vec2};

/// Forces on a model, spread to its nodes. Contributions add up.
#[derive(Debug, Clone, PartialEq)]
pub struct Loads<'m> {
    model: &'m Model,
    pub(crate) nodal: Vec<Vec2>,
}

impl<'m> Loads<'m> {
    pub fn new(model: &'m Model) -> Self {
        Self {
            model,
            nodal: vec![[0.0; 2]; model.mesh.nodes.len()],
        }
    }

    /// A force in newtons at a point in the material.
    pub fn point(&mut self, at: MaterialPoint, force: Vec2) -> Result<(), FeaError> {
        self.model.check_point(at)?;
        finite(force)?;
        self.spread(at.element, at.local, force);
        Ok(())
    }

    /// A force per volume (N/m³) on every element, such as density times gravity.
    pub fn body(&mut self, force: impl Fn(usize) -> Vec2) -> Result<(), FeaError> {
        for (i, e) in self.model.mesh.elements.iter().enumerate() {
            let f = force(i);
            finite(f)?;
            let corners = self.model.mesh.corners(i);
            let thickness = self.model.sections[e.section].thickness;
            for at in GAUSS_2X2 {
                let volume = gradients(&corners, at).1 * thickness;
                self.spread(i, at, f.map(|c| c * volume));
            }
        }
        Ok(())
    }

    /// A force per area (Pa) along one side of an element, given by position.
    pub fn traction(
        &mut self,
        element: usize,
        side: Side,
        traction: impl Fn(Vec2) -> Vec2,
    ) -> Result<(), FeaError> {
        let mesh = &self.model.mesh;
        let section = mesh
            .elements
            .get(element)
            .ok_or(FeaError::MissingReference)?
            .section;
        let corners = mesh.corners(element);
        for (s, weight) in GAUSS_3 {
            let (at, along) = side.at(s);
            let j = jacobian(&corners, at);
            let tangent = [0, 1].map(|c| along[0] * j[0][c] + along[1] * j[1][c]);
            let area =
                tangent[0].hypot(tangent[1]) * weight * self.model.sections[section].thickness;
            let mut position = [0.0; 2];
            for (n, p) in shape(at).iter().zip(&corners) {
                position[0] += n * p[0];
                position[1] += n * p[1];
            }
            let t = traction(position);
            finite(t)?;
            self.spread(element, at, t.map(|c| c * area));
        }
        Ok(())
    }

    fn spread(&mut self, element: usize, at: Vec2, force: Vec2) {
        for (n, node) in shape(at)
            .iter()
            .zip(self.model.mesh.elements[element].nodes)
        {
            self.nodal[node][0] += n * force[0];
            self.nodal[node][1] += n * force[1];
        }
    }
}

fn finite(v: Vec2) -> Result<(), FeaError> {
    if v.iter().all(|c| c.is_finite()) {
        Ok(())
    } else {
        Err(FeaError::InvalidNumber)
    }
}
