use std::panic::{AssertUnwindSafe, catch_unwind};

use bh_model::{Challenge, Report, Standing, Structure, Verdict, structure_cost};
use bh_sim::Trial;

use crate::{Aim, Brief, aims};

/// Frames to compute between looks at how the test goes.
const FRAMES: usize = 2;
/// Moments at which something may break before a design counts as failed. A crack in a piling or a deck
/// that still carries is fine, as it is in the game, but a collapse takes minutes to compute.
const BREAKS: usize = 5;

/// A design, and what the test said of it.
#[derive(Debug, Clone)]
pub struct Tried {
    pub structure: Structure,
    pub cost: f64,
    /// Whether it met the main goal, whatever it costs.
    pub passed: bool,
    /// Whether anything broke on the way.
    pub cracked: bool,
    /// Whether it earned the achievement of each of [`aims`] after the first.
    pub earned: Vec<bool>,
    /// Whether the simulation crashed, which is a mistake in it.
    pub crashed: bool,
}

/// Runs one design through the test of the game. `None` if its shape is impossible.
pub fn try_design(brief: &Brief, structure: Structure) -> Option<Tried> {
    let cost = structure_cost(&structure, &brief.site, brief.width).ok()?;
    let challenge = challenge(brief, &aims(brief));
    let result = catch_unwind(AssertUnwindSafe(|| run(brief, &challenge, &structure)));
    let crashed = result.is_err();
    let (report, breaks) = result.ok().flatten().unzip();
    Some(Tried {
        structure,
        cost,
        passed: (report.as_ref()).is_some_and(|report| report.verdict == Verdict::Passed),
        earned: report.map_or_else(
            || vec![false; challenge.achievements.len()],
            |report| {
                (report.achievements.iter())
                    .map(|decided| decided.standing == Standing::Earned)
                    .collect()
            },
        ),
        cracked: breaks.is_some_and(|breaks| breaks > 0),
        crashed,
    })
}

/// What tells in one test how a design does on all [`aims`].
fn challenge(brief: &Brief, aims: &[Aim]) -> Challenge {
    Challenge {
        achievements: aims.iter().filter_map(|a| a.achievement.clone()).collect(),
        ..brief.without_prices()
    }
}

/// Also says how often something broke. `None` if it cannot be tested or falls apart.
fn run(brief: &Brief, challenge: &Challenge, structure: &Structure) -> Option<(Report, usize)> {
    let mut trial = Trial::new(structure, &brief.site, brief.width, challenge).ok()?;
    let mut breaks = 0;
    while trial.report().verdict == Verdict::Undecided && !trial.is_stuck() {
        breaks += trial.record(FRAMES).structure.meshes.len();
        // The first part begins with the mesh as built, and each break adds one.
        if breaks > 1 + BREAKS {
            return None;
        }
    }
    Some((trial.report(), breaks.saturating_sub(1)))
}
