//! A whole test of a design: the crossing, its score, and when it ends.

use bh_model::{Challenge, Design, Report, Score, Site, Structure, structure_cost};

use crate::SimError;
use crate::crossing::{Crossing, CrossingRecording};

/// Seconds that a test goes on after the verdict, to show what becomes of the structure.
/// PLACEHOLDER: not tuned.
const LINGER: f64 = 2.0;

pub struct Trial {
    crossing: Crossing,
    score: Score,
    time: f64,
}

impl Trial {
    /// Starts like [`Crossing::new`].
    pub fn new(
        structure: &Structure,
        site: &Site,
        width: f64,
        challenge: &Challenge,
    ) -> Result<Self, SimError> {
        let Challenge {
            vehicle,
            route,
            goal,
            achievements,
        } = challenge;
        let crossing = Crossing::new(structure, site, width, vehicle, route)?;
        let design = structure_cost(structure, site, width)
            .and_then(|cost| Design::new(structure, site, cost))
            .map_err(|_| SimError::OutOfRange)?;
        let score = Score::new(goal, achievements, 1, 0, design).ok_or(SimError::InvalidGoal)?;
        Ok(Self {
            crossing,
            score,
            time: 0.0,
        })
    }

    /// Carries on for this many frames and returns them. The first part also has the start.
    pub fn record(&mut self, frames: usize) -> CrossingRecording {
        let part = self.crossing.record(frames);
        for moment in part.moments() {
            self.time = moment.time;
            self.score.see(&moment);
        }
        part
    }

    /// The score up to the last frame.
    pub fn report(&self) -> Report {
        self.score.report()
    }

    /// Whether there is nothing more to see. Every goal has a time by which it is decided, so this
    /// always comes.
    pub fn is_over(&self) -> bool {
        let decided = self.score.report().decided_at;
        self.is_stuck() || decided.is_some_and(|at| self.time - at >= LINGER)
    }

    /// Whether the simulation had to give up. No more frames will come. Without a verdict by then,
    /// the test says nothing about the design.
    pub fn is_stuck(&self) -> bool {
        self.crossing.is_stuck()
    }
}
