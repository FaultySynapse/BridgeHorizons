use bh_model::{Challenge, Report, Standing, Structure, Verdict, structure_cost};
use bh_sim::{BondState, Trial};

use crate::guard::guarded;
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
    /// Whether glue or bolts let go anywhere.
    pub let_go: bool,
    /// Whether it earned the achievement of each of [`aims`] after the first.
    pub earned: Vec<bool>,
    /// Whether the simulation crashed, which is a mistake in it.
    pub crashed: bool,
}

/// Runs one design through the test of the game. `None` if its shape is impossible.
pub fn try_design(brief: &Brief, structure: Structure) -> Option<Tried> {
    try_for(brief, structure, 0)
}

/// The same for one of [`aims`]. It stops as soon as that is out of reach, and then the design counts as
/// failed for all of them.
pub fn try_for(brief: &Brief, structure: Structure, aim: usize) -> Option<Tried> {
    let cost = structure_cost(&structure, &brief.site, brief.width).ok()?;
    let challenge = challenge(brief, &aims(brief));
    let result = guarded(|| run(brief, &challenge, &structure, aim));
    let crashed = result.is_none();
    let Ran {
        report,
        cracked,
        let_go,
    } = result.unwrap_or_default();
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
        cracked,
        let_go,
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

#[derive(Default)]
struct Ran {
    /// `None` if the design cannot be tested, falls apart or misses the aim.
    report: Option<Report>,
    cracked: bool,
    let_go: bool,
}

fn run(brief: &Brief, challenge: &Challenge, structure: &Structure, aim: usize) -> Ran {
    let mut ran = Ran::default();
    let Ok(mut trial) = Trial::new(structure, &brief.site, brief.width, challenge) else {
        return ran;
    };
    let mut meshes = 0;
    while trial.report().verdict == Verdict::Undecided && !trial.is_stuck() {
        let part = trial.record(FRAMES).structure;
        // The first part begins with the mesh as built, and each break adds one.
        meshes += part.meshes.len();
        ran.cracked = meshes > 1;
        ran.let_go |=
            (part.frames.iter()).any(|frame| frame.result.bonds.iter().any(BondState::has_let_go));
        let is_missed = aim > 0 && {
            let achievements = trial.report().achievements;
            achievements[aim - 1].standing == Standing::Missed
        };
        if is_missed || meshes > 1 + BREAKS {
            return ran;
        }
    }
    ran.report = Some(trial.report());
    ran
}
