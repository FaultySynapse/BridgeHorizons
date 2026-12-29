use bh_fea::{Loads, Solver};
use bh_model::{Site, Structure};

use crate::SimError;
use crate::build::{Parts, build};
use crate::results::{AnalysisMesh, AnalysisResult, read_mesh, read_result};

/// A structure on its site, ready to be asked what loads do to it.
///
/// Building one does most of the work. Each load after that is cheap.
pub struct Analysis {
    solver: Solver,
    self_weight: Loads,
    parts: Parts,
}

impl Analysis {
    /// `width` is the out-of-plane size of the structure in metres.
    pub fn new(structure: &Structure, site: &Site, width: f64) -> Result<Self, SimError> {
        let (model, parts) = build(structure, site, width)?;
        let solver = Solver::new(model).map_err(|error| parts.explain(error))?;
        Ok(Self {
            self_weight: parts.weight(solver.model(), 1.0),
            solver,
            parts,
        })
    }

    /// The members as triangles, for drawing. Anchors are left out.
    pub fn mesh(&self) -> AnalysisMesh {
        read_mesh(&self.solver.model().mesh, self.parts.members())
    }

    /// What the structure does under nothing but its own weight.
    pub fn under_own_weight(&self) -> AnalysisResult {
        let solution = self.solver.solve(&self.self_weight);
        read_result(&self.solver, &solution, self.parts.members())
    }
}
