use bh_fea::{Loads, Solution, Solver, Vec2};
use bh_model::{Site, Structure, TestLoad};

use crate::SimError;
use crate::build::{GRAVITY, Parts, build};
use crate::forces::Pieces;
use crate::loads::Surface;
use crate::results::{AnalysisMesh, AnalysisResult, read_mesh, read_result};

/// A structure on its site, ready to be asked what loads do to it.
///
/// Building one does most of the work. Each load after that is cheap.
pub struct Analysis {
    solver: Solver,
    self_weight: Loads,
    /// The same, with that of cables where they are held.
    carried: Loads,
    /// Under its own weight.
    at_rest: Solution,
    parts: Parts,
    pieces: Pieces,
}

/// What a structure does under its own weight and test loads.
#[derive(Debug, Clone, PartialEq)]
pub struct Loaded {
    pub result: AnalysisResult,
    /// One for each load, or `None` if there is nothing under it. Such a load is left out.
    pub standing: Vec<Option<Standing>>,
}

/// Where a load stands on the structure or the ground.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Standing {
    /// On the structure as built.
    pub position: Vec2,
    /// How far the surface there moves, in metres.
    pub displacement: Vec2,
}

impl Analysis {
    /// `width` is the out-of-plane size of the structure in metres.
    pub fn new(structure: &Structure, site: &Site, width: f64) -> Result<Self, SimError> {
        let (model, parts) = build(structure, site, width)?;
        let self_weight = parts.weight(&model);
        let carried = parts.weight_as_held(&model);
        let solver = Solver::under(model, &carried).map_err(|error| parts.explain(error))?;
        let at_rest = (solver.solve(&carried)).map_err(|error| parts.explain(error))?;
        Ok(Self {
            self_weight,
            carried,
            at_rest,
            pieces: Pieces::of(&read_mesh(&solver.model().mesh, &parts)),
            solver,
            parts,
        })
    }

    /// The members as triangles, for drawing. Anchors are left out.
    pub fn mesh(&self) -> AnalysisMesh {
        read_mesh(&self.solver.model().mesh, &self.parts)
    }

    /// What the structure does under nothing but its own weight.
    pub fn under_own_weight(&self) -> AnalysisResult {
        self.read(&self.at_rest)
    }

    /// The furthest that any point moves under nothing but its own weight, in metres.
    pub fn sag(&self) -> f64 {
        (self.under_own_weight().displacements.iter())
            .map(|[x, y]| x.hypot(*y))
            .fold(0.0, f64::max)
    }

    fn read(&self, solution: &Solution) -> AnalysisResult {
        read_result(
            &self.solver,
            solution,
            &self.parts,
            &self.pieces,
            &self.self_weight,
        )
    }

    /// What the structure does under its own weight and these loads.
    pub fn under(&self, loads: &[TestLoad]) -> Result<Loaded, SimError> {
        let model = self.solver.model();
        let surface = Surface::of(&model.mesh, self.parts.overlaps());
        let footings: Vec<_> = loads.iter().map(|load| surface.under(load)).collect();
        let mut total = self.carried.clone();
        for (load, footing) in loads.iter().zip(&footings) {
            let Some(footing) = footing else { continue };
            let share = load.mass * GRAVITY / footing.spread.len() as f64;
            for &at in &footing.spread {
                (total.point(model, at, [0.0, -share])).map_err(|_| SimError::OutOfRange)?;
            }
        }
        let solution = (self.solver.solve(&total)).map_err(|error| self.parts.explain(error))?;
        let standing = (footings.into_iter())
            .map(|footing| {
                let at = footing?.middle;
                Some(Standing {
                    position: model.mesh.position(at.element, at.local),
                    displacement: self.solver.displacement_at(&solution, at),
                })
            })
            .collect();
        Ok(Loaded {
            result: self.read(&solution),
            standing,
        })
    }
}
