use crate::element::{GAUSS_2X2, GAUSS_3, Side, gradients, jacobian, shape};
use crate::{FeaError, MaterialPoint, Model, Vec2};

/// Forces on a model, spread to its nodes. Contributions add up.
///
/// Pass the same model each time. Loads can be kept, for example to reuse self-weight.
#[derive(Debug, Clone, PartialEq)]
pub struct Loads {
    pub(crate) nodal: Vec<Vec2>,
}

impl Loads {
    pub fn new(model: &Model) -> Self {
        Self {
            nodal: vec![[0.0; 2]; model.mesh.nodes.len()],
        }
    }

    /// The force on each node, in newtons. A node's share of a load can point the other way, and only
    /// their sums mean something.
    pub fn at_nodes(&self) -> &[Vec2] {
        &self.nodal
    }

    /// A force in newtons at a point in the material.
    pub fn point(&mut self, model: &Model, at: MaterialPoint, force: Vec2) -> Result<(), FeaError> {
        self.check_model(model)?;
        model.check_point(at)?;
        finite(force)?;
        self.spread(model, at.element, at.local, force);
        Ok(())
    }

    /// A force per volume (N/m³) on every element, such as density times gravity.
    pub fn body(&mut self, model: &Model, force: impl Fn(usize) -> Vec2) -> Result<(), FeaError> {
        self.check_model(model)?;
        for (i, e) in model.mesh.elements.iter().enumerate() {
            let f = force(i);
            finite(f)?;
            let corners = model.mesh.corners(i);
            let thickness = model.sections[e.section].thickness;
            for at in GAUSS_2X2 {
                let volume = gradients(&corners, at).1 * thickness;
                self.spread(model, i, at, f.map(|c| c * volume));
            }
        }
        Ok(())
    }

    /// A force per area (Pa) along one side of an element, given by position.
    pub fn traction(
        &mut self,
        model: &Model,
        element: usize,
        side: Side,
        traction: impl Fn(Vec2) -> Vec2,
    ) -> Result<(), FeaError> {
        self.check_model(model)?;
        let mesh = &model.mesh;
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
            let area = tangent[0].hypot(tangent[1]) * weight * model.sections[section].thickness;
            let mut position = [0.0; 2];
            for (n, p) in shape(at).iter().zip(&corners) {
                position[0] += n * p[0];
                position[1] += n * p[1];
            }
            let t = traction(position);
            finite(t)?;
            self.spread(model, element, at, t.map(|c| c * area));
        }
        Ok(())
    }

    /// Adds another set of loads on the same model, multiplied by `factor`.
    pub fn add(&mut self, other: &Loads, factor: f64) -> Result<(), FeaError> {
        if other.nodal.len() != self.nodal.len() {
            return Err(FeaError::MissingReference);
        }
        finite([factor, 0.0])?;
        for (sum, force) in self.nodal.iter_mut().zip(&other.nodal) {
            sum[0] += factor * force[0];
            sum[1] += factor * force[1];
        }
        Ok(())
    }

    fn check_model(&self, model: &Model) -> Result<(), FeaError> {
        if self.nodal.len() == model.mesh.nodes.len() {
            Ok(())
        } else {
            Err(FeaError::MissingReference)
        }
    }

    fn spread(&mut self, model: &Model, element: usize, at: Vec2, force: Vec2) {
        for (n, node) in shape(at).iter().zip(model.mesh.elements[element].nodes) {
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
