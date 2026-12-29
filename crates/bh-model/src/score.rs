//! How a test of one design is doing on everything that its scenario asks for.

use serde::{Deserialize, Serialize};

use crate::{
    Achievement, Judge, Moment, Outcome, PassRule, Route, Standing, Structure, Vehicle, Verdict,
};

/// What a scenario puts a structure through, and what it asks of it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Challenge {
    pub vehicle: Vehicle,
    pub route: Route,
    /// The parts of the main goal.
    pub goal: Vec<PassRule>,
    pub achievements: Vec<Achievement>,
}

/// Keeps score while a test runs.
#[derive(Debug, Clone)]
pub struct Score {
    judge: Judge,
    structure: Structure,
    cost: f64,
    achievements: Vec<(Achievement, Decided)>,
}

/// How an achievement stands, and since when. It changes at most once in a test.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Decided {
    pub standing: Standing,
    /// Seconds since the test began, so that playback can show it at the right moment.
    pub since: f64,
}

/// The score so far.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Report {
    pub verdict: Verdict,
    /// When the verdict fell, in seconds since the test began.
    #[serde(rename = "decidedAt")]
    pub decided_at: Option<f64>,
    /// One for each part of the main goal, in the scenario's order.
    pub goal: Vec<Outcome>,
    /// One for each achievement, in the scenario's order.
    pub achievements: Vec<Decided>,
}

impl Score {
    /// For a test of this structure, which costs `cost`. `None` if what the scenario asks for makes
    /// no sense, as [`Judge::new`] and [`Achievement::is_usable`] say.
    pub fn new(
        goal: &[PassRule],
        achievements: &[Achievement],
        vehicles: usize,
        loads: usize,
        structure: &Structure,
        cost: f64,
    ) -> Option<Self> {
        let judge = Judge::new(goal, vehicles, loads)?;
        let start = |achievement: &Achievement| {
            let standing = achievement.standing(structure, cost, None);
            (
                achievement.clone(),
                Decided {
                    standing,
                    since: 0.0,
                },
            )
        };
        (achievements.iter().all(Achievement::is_usable)).then(|| Self {
            judge,
            structure: structure.clone(),
            cost,
            achievements: achievements.iter().map(start).collect(),
        })
    }

    /// Shows it the next moment, as for [`Judge::see`].
    pub fn see(&mut self, moment: &Moment) {
        self.judge.see(moment);
        let so_far = self.judge.so_far();
        for (achievement, decided) in &mut self.achievements {
            let standing = achievement.standing(&self.structure, self.cost, Some(&so_far));
            if standing != decided.standing {
                *decided = Decided {
                    standing,
                    since: moment.time,
                };
            }
        }
    }

    pub fn report(&self) -> Report {
        Report {
            verdict: self.judge.verdict(),
            decided_at: self.judge.decided_at(),
            goal: self.judge.outcomes().to_vec(),
            achievements: self.achievements.iter().map(|(_, d)| *d).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Progress::{self, Arrived, InTheAir, OnTheWay};

    const GOAL: [PassRule; 1] = [PassRule::VehiclesCross { within: 10.0 }];

    fn score(cost: f64, moments: &[(f64, Progress, f64)]) -> Report {
        let achievements = [
            Achievement::CostsAtMost { cost: 500.0 },
            Achievement::KeepsClearOfFailure { margin: 0.1 },
        ];
        let structure = Structure::default();
        let mut score = Score::new(&GOAL, &achievements, 1, 0, &structure, cost).unwrap();
        for &(time, progress, stress) in moments {
            score.see(&Moment {
                time,
                vehicles: vec![progress],
                loads: vec![],
                stress,
            });
        }
        score.report()
    }

    fn standings(report: &Report) -> Vec<(Standing, f64)> {
        let pair = |d: &Decided| (d.standing, d.since);
        report.achievements.iter().map(pair).collect()
    }

    #[test]
    fn says_when_each_thing_was_decided() {
        let moments = [
            (0.0, OnTheWay, 0.5),
            (2.0, OnTheWay, 0.95),
            (3.0, OnTheWay, 0.5),
            (8.0, Arrived, 0.5),
            (9.0, Arrived, 0.5),
        ];
        let underway = score(400.0, &moments[..3]);
        assert_eq!(
            (underway.verdict, underway.decided_at),
            (Verdict::Undecided, None)
        );
        let halfway = [(Standing::Possible, 0.0), (Standing::Missed, 2.0)];
        assert_eq!(standings(&underway), halfway);

        let done = score(400.0, &moments);
        assert_eq!(
            (done.verdict, done.decided_at),
            (Verdict::Passed, Some(8.0))
        );
        assert_eq!(done.goal, [Outcome::Met { time: 8.0 }]);
        let end = [(Standing::Earned, 8.0), (Standing::Missed, 2.0)];
        assert_eq!(standings(&done), end);
    }

    #[test]
    fn what_the_design_rules_out_is_missed_from_the_start() {
        let done = score(600.0, &[(0.0, OnTheWay, 0.5), (8.0, Arrived, 0.5)]);
        let end = [(Standing::Missed, 0.0), (Standing::Earned, 8.0)];
        assert_eq!(standings(&done), end);
    }

    #[test]
    fn a_failed_test_earns_nothing() {
        let failed = score(400.0, &[(1.0, InTheAir, 0.5), (2.0, InTheAir, 0.5)]);
        assert_eq!(
            (failed.verdict, failed.decided_at),
            (Verdict::Failed, Some(2.0))
        );
        assert_eq!(standings(&failed), [(Standing::Missed, 2.0); 2]);
    }

    #[test]
    fn a_scenario_that_asks_for_nonsense_is_refused() {
        let new = |goal: &[PassRule], achievements: &[Achievement]| {
            Score::new(goal, achievements, 1, 0, &Structure::default(), 0.0)
        };
        assert!(new(&GOAL, &[]).is_some());
        assert!(new(&[], &[]).is_none());
        assert!(new(&GOAL, &[Achievement::CostsAtMost { cost: -1.0 }]).is_none());
    }
}
