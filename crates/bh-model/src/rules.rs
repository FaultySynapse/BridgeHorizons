//! The main goal of a scenario, and whether a test has met it.
//!
//! The judge is only told what can be seen of a test. It knows nothing about how that is simulated.

use serde::{Deserialize, Serialize};

use crate::{Area, Design, Passing, Point, TestSoFar};

/// A vehicle that nothing has held up for this many seconds has fallen, and not just hopped over a
/// bump. It is about 5 m further down by then.
/// PLACEHOLDER: not tuned. A longer jump counts as a fall even if it would land on the other side,
/// which takes the speed of a train. Touching falling pieces starts the second again.
const FALL_TIME: f64 = 1.0;

/// A vehicle that has stood still for this many seconds is stuck. It never waits for anything.
/// PLACEHOLDER: not tuned.
const STUCK_TIME: f64 = 2.0;

/// One part of a scenario's main goal. There are one or more, and a test passes when all are met.
///
/// A rule about a time is judged at the first moment seen at or after it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum PassRule {
    /// Every test vehicle gets to the other side. What happens to the structure does not count.
    VehiclesCross {
        /// Seconds into the test by which the last one has to be there. Ends a test in which one
        /// never arrives, for example because it rolls back and forth.
        within: f64,
    },
    /// A stationary load is still near the place where it began. Before that moment it may move
    /// further.
    LoadStays {
        /// Counted from zero.
        load: usize,
        /// The furthest it may be from where it began, in metres and in any direction.
        limit: f64,
        /// When to look, in seconds into the test.
        at: f64,
    },
    /// The structure costs no more than this, in game currency. Known before the test, and it does not
    /// end one: over budget, the player still learns whether the design holds.
    CostsAtMost { cost: f64 },
    /// No material is where something else has to get past. Like the cost, it is known before the test.
    /// Only the structure as built counts, not how it bends or falls.
    KeepsClear { of: Passing, area: Area },
}

impl PassRule {
    /// What the design alone decides about this, before any test.
    pub fn before_test(&self, design: &Design) -> Outcome {
        let (time, cost) = (0.0, design.cost);
        match *self {
            Self::CostsAtMost { cost: budget } if is_within(cost, budget) => Outcome::Met { time },
            Self::CostsAtMost { cost: budget } => Outcome::NotMet {
                time,
                reason: Reason::OverBudget {
                    by: cost.round() - budget,
                },
            },
            Self::KeepsClear { of, area } => {
                if design.outlines.iter().any(|o| area.is_blocked_by(o)) {
                    let reason = Reason::InTheWay { of };
                    Outcome::NotMet { time, reason }
                } else {
                    Outcome::Met { time }
                }
            }
            Self::VehiclesCross { .. } | Self::LoadStays { .. } => Outcome::Undecided,
        }
    }
}

/// Players see whole amounts, and what they see has to agree with this.
pub(crate) fn is_within(cost: f64, budget: f64) -> bool {
    cost.round() <= budget
}

/// What can be seen of a test at one moment.
#[derive(Debug, Clone, PartialEq)]
pub struct Moment {
    /// Seconds since the test began.
    pub time: f64,
    /// One for each test vehicle, always in the same order.
    pub vehicles: Vec<Progress>,
    /// Where each stationary load is, always in the same order.
    pub loads: Vec<Point>,
    /// The most that anything is stressed, as a share of what it can take. Infinite once something
    /// has broken.
    pub stress: f64,
}

/// How a vehicle is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Progress {
    OnTheWay,
    /// Nothing holds it up at this moment, or only what has fallen.
    InTheAir,
    /// It stands still.
    Stopped,
    Arrived,
}

/// What became of one rule. Once decided, it does not change.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Outcome {
    Undecided,
    /// `time` is when it was decided, so that playback can show it at the right moment.
    Met {
        time: f64,
    },
    NotMet {
        time: f64,
        reason: Reason,
    },
}

/// Why a rule was not met. Vehicles and loads are counted from zero.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Reason {
    VehicleFell {
        vehicle: usize,
    },
    /// It stopped before it got to the other side.
    VehicleStuck {
        vehicle: usize,
    },
    /// It was still on the way when time ran out.
    VehicleTooLate {
        vehicle: usize,
    },
    LoadMoved {
        load: usize,
        /// Metres from where it began.
        distance: f64,
    },
    OverBudget {
        /// In game currency.
        by: f64,
    },
    /// The structure is where these have to get past.
    InTheWay {
        of: Passing,
    },
}

impl Reason {
    /// Whether the test had no part in it.
    fn is_of_design(&self) -> bool {
        matches!(self, Self::OverBudget { .. } | Self::InTheWay { .. })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    /// If the test cannot go on, it says nothing about the design.
    Undecided,
    Passed,
    /// Decided by the first rule that is not met in the test. The others can still be decided. A
    /// design that is over budget or in the way fails once it would have passed.
    Failed,
}

/// Watches one test from its start.
#[derive(Debug, Clone)]
pub struct Judge {
    rules: Vec<PassRule>,
    outcomes: Vec<Outcome>,
    /// How each vehicle was doing at the last moment, and since when.
    progress: Vec<(Progress, f64)>,
    /// When the verdict fell.
    decided_at: Option<f64>,
    load_count: usize,
    /// Where the loads were at the first moment.
    loads_began: Option<Vec<Point>>,
    peak_stress: f64,
}

impl Judge {
    /// `None` if the rules make no sense for a test with this many vehicles and stationary loads,
    /// or if there are none for the test to decide. `design` is what gets tested.
    pub fn new(rules: &[PassRule], vehicles: usize, loads: usize, design: &Design) -> Option<Self> {
        let positive = |v: f64| v.is_finite() && v > 0.0;
        let usable = |rule: &PassRule| match *rule {
            PassRule::VehiclesCross { within } => vehicles > 0 && positive(within),
            PassRule::LoadStays { load, limit, at } => {
                load < loads && positive(limit) && positive(at)
            }
            PassRule::CostsAtMost { cost } => positive(cost),
            PassRule::KeepsClear { area, .. } => area.is_usable(),
        };
        let outcomes: Vec<_> = rules.iter().map(|rule| rule.before_test(design)).collect();
        let is_open = outcomes.contains(&Outcome::Undecided);
        (is_open && rules.iter().all(usable)).then(|| Self {
            rules: rules.to_vec(),
            outcomes,
            progress: vec![(Progress::OnTheWay, 0.0); vehicles],
            decided_at: None,
            load_count: loads,
            loads_began: None,
            peak_stress: 0.0,
        })
    }

    /// Shows it the next moment. Call this from the start of the test, in order of time. A load has
    /// moved from where it was at the first moment. The structure usually carries itself by then, but
    /// not if a part of it can swing (#66). Its own sag then counts as well.
    ///
    /// # Panics
    ///
    /// If the moment has another number of vehicles or loads than the test.
    pub fn see(&mut self, moment: &Moment) {
        assert_eq!(moment.vehicles.len(), self.progress.len());
        assert_eq!(moment.loads.len(), self.load_count);
        // What happens after the verdict no longer counts.
        if self.decided_at.is_none() {
            self.peak_stress = self.peak_stress.max(moment.stress);
        }
        for (held, &now) in self.progress.iter_mut().zip(&moment.vehicles) {
            if held.0 != now {
                *held = (now, moment.time);
            }
        }
        let began = (self.loads_began).get_or_insert_with(|| moment.loads.clone());
        for (rule, outcome) in self.rules.iter().zip(&mut self.outcomes) {
            if *outcome == Outcome::Undecided {
                *outcome = match *rule {
                    PassRule::VehiclesCross { within } => {
                        vehicles_cross(moment.time, &self.progress, within)
                    }
                    PassRule::LoadStays { load, limit, at } => {
                        load_stays(moment, began[load], load, limit, at)
                    }
                    // Decided before the test.
                    PassRule::CostsAtMost { .. } | PassRule::KeepsClear { .. } => continue,
                };
            }
        }
        if self.decided_at.is_none() && self.verdict() != Verdict::Undecided {
            self.decided_at = Some(moment.time);
        }
    }

    /// The time of the moment that decided the verdict.
    pub fn decided_at(&self) -> Option<f64> {
        self.decided_at
    }

    /// One for each rule, in the same order.
    pub fn outcomes(&self) -> &[Outcome] {
        &self.outcomes
    }

    /// What [achievements](crate::Achievement) need to know.
    pub fn so_far(&self) -> TestSoFar {
        TestSoFar {
            verdict: self.verdict(),
            peak_stress: self.peak_stress,
        }
    }

    pub fn verdict(&self) -> Verdict {
        let any = |test: fn(&Outcome) -> bool| self.outcomes.iter().any(test);
        let failed_in_test = any(|o| match o {
            Outcome::NotMet { reason, .. } => !reason.is_of_design(),
            _ => false,
        });
        if failed_in_test {
            Verdict::Failed
        } else if any(|o| matches!(o, Outcome::Undecided)) {
            Verdict::Undecided
        } else if any(|o| matches!(o, Outcome::NotMet { .. })) {
            Verdict::Failed
        } else {
            Verdict::Passed
        }
    }
}

fn vehicles_cross(time: f64, progress: &[(Progress, f64)], within: f64) -> Outcome {
    let Some(missing) = (progress.iter()).position(|(p, _)| *p != Progress::Arrived) else {
        return Outcome::Met { time };
    };
    let lost = (progress.iter().enumerate()).find_map(|(vehicle, &(progress, since))| {
        let held = time - since;
        match progress {
            Progress::InTheAir if held >= FALL_TIME => Some(Reason::VehicleFell { vehicle }),
            Progress::Stopped if held >= STUCK_TIME => Some(Reason::VehicleStuck { vehicle }),
            _ => None,
        }
    });
    let too_late = (time >= within).then_some(Reason::VehicleTooLate { vehicle: missing });
    match lost.or(too_late) {
        Some(reason) => Outcome::NotMet { time, reason },
        None => Outcome::Undecided,
    }
}

fn load_stays(moment: &Moment, began: Point, load: usize, limit: f64, at: f64) -> Outcome {
    let time = moment.time;
    if time < at {
        return Outcome::Undecided;
    }
    let now = moment.loads[load];
    let distance = (now.x - began.x).hypot(now.y - began.y);
    if distance <= limit {
        Outcome::Met { time }
    } else {
        Outcome::NotMet {
            time,
            reason: Reason::LoadMoved { load, distance },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Progress::{Arrived, InTheAir, OnTheWay};
    use super::*;
    use crate::Outline;

    const CROSS: PassRule = PassRule::VehiclesCross { within: 10.0 };
    const STAYS: PassRule = PassRule::LoadStays {
        load: 0,
        limit: 0.5,
        at: 5.0,
    };

    fn costing(cost: f64) -> Design {
        Design {
            cost,
            ..Design::default()
        }
    }

    fn vehicles(time: f64, vehicles: &[Progress]) -> Moment {
        Moment {
            time,
            vehicles: vehicles.to_vec(),
            loads: vec![],
            stress: 0.5,
        }
    }

    fn load(time: f64, x: f64, y: f64) -> Moment {
        Moment {
            time,
            vehicles: vec![],
            loads: vec![Point { x, y }],
            stress: 0.5,
        }
    }

    fn judge_vehicles(moments: &[(f64, [Progress; 2])]) -> Judge {
        let mut judge = Judge::new(&[CROSS], 2, 0, &Design::default()).unwrap();
        for (time, progress) in moments {
            judge.see(&vehicles(*time, progress));
        }
        judge
    }

    fn judge_load(moments: &[(f64, f64, f64)]) -> Judge {
        let mut judge = Judge::new(&[STAYS], 0, 1, &Design::default()).unwrap();
        for &(time, x, y) in moments {
            judge.see(&load(time, x, y));
        }
        judge
    }

    #[test]
    fn passes_only_once_every_vehicle_is_across() {
        let mut judge = judge_vehicles(&[(0.0, [OnTheWay; 2]), (6.0, [Arrived, OnTheWay])]);
        assert_eq!(judge.verdict(), Verdict::Undecided);
        judge.see(&vehicles(8.0, &[Arrived; 2]));
        assert_eq!(judge.verdict(), Verdict::Passed);
        assert_eq!(judge.outcomes(), [Outcome::Met { time: 8.0 }]);
    }

    #[test]
    fn a_vehicle_that_is_stuck_fails_when_time_runs_out() {
        let mut judge = judge_vehicles(&[(0.0, [OnTheWay; 2]), (9.9, [Arrived, OnTheWay])]);
        assert_eq!(judge.verdict(), Verdict::Undecided);
        judge.see(&vehicles(10.0, &[Arrived, OnTheWay]));
        assert_eq!(judge.verdict(), Verdict::Failed);
        let reason = Reason::VehicleTooLate { vehicle: 1 };
        assert_eq!(judge.outcomes(), [Outcome::NotMet { time: 10.0, reason }]);
    }

    #[test]
    fn a_fall_fails_at_once_but_hops_do_not() {
        let mut judge = judge_vehicles(&[
            (0.0, [OnTheWay; 2]),
            (1.0, [OnTheWay, InTheAir]),
            (1.9, [OnTheWay, InTheAir]),
            // It lands, and hops again.
            (2.0, [OnTheWay; 2]),
            (2.1, [OnTheWay, InTheAir]),
            (3.0, [OnTheWay, InTheAir]),
        ]);
        assert_eq!(judge.verdict(), Verdict::Undecided);
        judge.see(&vehicles(3.2, &[OnTheWay, InTheAir]));
        let reason = Reason::VehicleFell { vehicle: 1 };
        assert_eq!(judge.outcomes(), [Outcome::NotMet { time: 3.2, reason }]);
    }

    #[test]
    fn a_vehicle_that_stops_for_good_is_stuck() {
        use super::Progress::Stopped;
        let mut judge = judge_vehicles(&[
            (1.0, [OnTheWay, Stopped]),
            // It gets going again.
            (2.5, [OnTheWay, OnTheWay]),
            (3.0, [OnTheWay, Stopped]),
            (4.9, [OnTheWay, Stopped]),
        ]);
        assert_eq!(
            (judge.verdict(), judge.decided_at()),
            (Verdict::Undecided, None)
        );
        judge.see(&vehicles(5.0, &[OnTheWay, Stopped]));
        let reason = Reason::VehicleStuck { vehicle: 1 };
        assert_eq!(judge.outcomes(), [Outcome::NotMet { time: 5.0, reason }]);
        judge.see(&vehicles(6.0, &[OnTheWay, Stopped]));
        assert_eq!(judge.decided_at(), Some(5.0));
    }

    #[test]
    fn a_load_may_move_in_the_meantime_but_not_be_far_off_when_it_counts() {
        // It does not begin at zero, and moves by 0.3 and 0.4, which is just within 0.5.
        let near = judge_load(&[(0.0, 2.0, 1.0), (3.0, 2.0, -1.0), (5.0, 2.3, 0.6001)]);
        assert_eq!(near.outcomes(), [Outcome::Met { time: 5.0 }]);

        let far = judge_load(&[(0.0, 2.0, 1.0), (4.9, 2.0, 1.0), (5.1, 2.0, 0.25)]);
        let reason = Reason::LoadMoved {
            load: 0,
            distance: 0.75,
        };
        assert_eq!(far.outcomes(), [Outcome::NotMet { time: 5.1, reason }]);
    }

    #[test]
    fn each_load_is_measured_from_its_own_start() {
        let rule = |load| PassRule::LoadStays {
            load,
            limit: 0.5,
            at: 5.0,
        };
        let mut judge = Judge::new(&[rule(1), rule(0)], 0, 2, &Design::default()).unwrap();
        for (time, y) in [(0.0, 3.0), (5.0, 1.0)] {
            judge.see(&Moment {
                time,
                vehicles: vec![],
                loads: vec![Point { x: -4.0, y: 0.0 }, Point { x: 4.0, y }],
                stress: 0.5,
            });
        }
        let reason = Reason::LoadMoved {
            load: 1,
            distance: 2.0,
        };
        assert_eq!(
            judge.outcomes(),
            [
                Outcome::NotMet { time: 5.0, reason },
                Outcome::Met { time: 5.0 }
            ]
        );
    }

    #[test]
    fn a_vehicle_that_hopped_as_it_arrived_has_not_fallen() {
        let judge = judge_vehicles(&[
            (4.0, [InTheAir, OnTheWay]),
            (4.5, [Arrived, OnTheWay]),
            (6.0, [Arrived, OnTheWay]),
            (7.0, [Arrived; 2]),
        ]);
        assert_eq!(judge.outcomes(), [Outcome::Met { time: 7.0 }]);
    }

    #[test]
    fn the_highest_stress_counts_until_the_verdict() {
        let mut judge = Judge::new(&[CROSS], 1, 0, &Design::default()).unwrap();
        for (time, progress, stress, peak) in [
            (0.0, OnTheWay, 0.2, 0.2),
            (1.0, OnTheWay, 0.7, 0.7),
            (2.0, OnTheWay, 0.3, 0.7),
            // The moment that decides still counts.
            (3.0, Arrived, 0.8, 0.8),
            (4.0, Arrived, f64::INFINITY, 0.8),
        ] {
            judge.see(&Moment {
                stress,
                ..vehicles(time, &[progress])
            });
            assert_eq!(judge.so_far().peak_stress, peak);
        }
        assert_eq!(judge.so_far().verdict, Verdict::Passed);
    }

    #[test]
    fn a_decision_stands() {
        let mut passed = judge_load(&[(0.0, 0.0, 0.0), (5.0, 0.0, 0.0), (6.0, 0.0, -9.0)]);
        assert_eq!(passed.verdict(), Verdict::Passed);
        passed = judge_vehicles(&[(1.0, [Arrived; 2]), (20.0, [InTheAir; 2])]);
        assert_eq!(passed.outcomes(), [Outcome::Met { time: 1.0 }]);
        let failed = judge_vehicles(&[(10.0, [OnTheWay; 2]), (11.0, [Arrived; 2])]);
        assert_eq!(failed.verdict(), Verdict::Failed);
    }

    #[test]
    fn every_rule_has_to_be_met() {
        let see = |judge: &mut Judge, time, progress, y| {
            judge.see(&Moment {
                time,
                vehicles: vec![progress],
                loads: vec![Point { x: 0.0, y }],
                stress: 0.5,
            });
        };
        let new = || Judge::new(&[CROSS, STAYS], 1, 1, &Design::default()).unwrap();

        let mut both = new();
        see(&mut both, 0.0, OnTheWay, 0.0);
        see(&mut both, 5.0, OnTheWay, 0.0);
        assert_eq!(both.verdict(), Verdict::Undecided);
        see(&mut both, 7.0, Arrived, 0.0);
        assert_eq!(both.verdict(), Verdict::Passed);

        let mut one = new();
        see(&mut one, 0.0, OnTheWay, 0.0);
        see(&mut one, 5.0, OnTheWay, -1.0);
        assert_eq!(one.verdict(), Verdict::Failed);
        // The player still gets to know about the other.
        see(&mut one, 7.0, Arrived, -1.0);
        assert_eq!(one.verdict(), Verdict::Failed);
        assert_eq!(one.outcomes()[0], Outcome::Met { time: 7.0 });
    }

    #[test]
    fn a_design_over_budget_fails_only_once_it_would_have_passed() {
        let budget = PassRule::CostsAtMost { cost: 500.0 };
        let judge = |cost, last| {
            let mut judge = Judge::new(&[CROSS, budget], 1, 0, &costing(cost)).unwrap();
            judge.see(&vehicles(0.0, &[OnTheWay]));
            assert_eq!(judge.verdict(), Verdict::Undecided);
            judge.see(&vehicles(2.0, &[last]));
            judge.see(&vehicles(4.0, &[last]));
            judge
        };
        let over = Outcome::NotMet {
            time: 0.0,
            reason: Reason::OverBudget { by: 101.0 },
        };
        let dear = judge(600.7, Arrived);
        assert_eq!(dear.outcomes(), [Outcome::Met { time: 2.0 }, over]);
        assert_eq!(dear.verdict(), Verdict::Failed);
        assert_eq!(dear.decided_at(), Some(2.0));
        // It learns about both.
        let weak = judge(600.7, InTheAir);
        let reason = Reason::VehicleFell { vehicle: 0 };
        let fell = Outcome::NotMet { time: 4.0, reason };
        assert_eq!(weak.outcomes(), [fell, over]);
        assert_eq!(weak.decided_at(), Some(4.0));
        // Shown as 500.
        let cheap = judge(500.4, Arrived);
        assert_eq!(cheap.verdict(), Verdict::Passed);
        assert_eq!(cheap.outcomes()[1], Outcome::Met { time: 0.0 });
    }

    #[test]
    fn a_design_in_the_way_fails_only_once_it_would_have_passed() {
        let clear = PassRule::KeepsClear {
            of: Passing::Ships,
            area: Area {
                left: -5.0,
                right: 5.0,
                bottom: -10.0,
                top: -1.0,
            },
        };
        let judge = |y: f64| {
            let corners = [(-1.0, y), (1.0, y), (1.0, y + 1.0), (-1.0, y + 1.0)];
            let design = Design {
                outlines: vec![Outline {
                    boundary: corners.map(|(x, y)| Point { x, y }).to_vec(),
                    holes: vec![],
                }],
                ..Design::default()
            };
            let mut judge = Judge::new(&[CROSS, clear], 1, 0, &design).unwrap();
            assert_eq!(judge.verdict(), Verdict::Undecided);
            judge.see(&vehicles(2.0, &[Arrived]));
            judge
        };
        let above = judge(-1.0);
        assert_eq!(above.verdict(), Verdict::Passed);
        assert_eq!(above.outcomes()[1], Outcome::Met { time: 0.0 });
        let within = judge(-3.0);
        assert_eq!(within.verdict(), Verdict::Failed);
        let reason = Reason::InTheWay { of: Passing::Ships };
        assert_eq!(within.outcomes()[1], Outcome::NotMet { time: 0.0, reason });
    }

    #[test]
    fn rules_that_make_no_sense_are_refused() {
        assert!(Judge::new(&[], 1, 1, &Design::default()).is_none());
        // A test would have nothing to decide.
        let budget = |cost| PassRule::CostsAtMost { cost };
        assert!(Judge::new(&[budget(500.0)], 1, 1, &Design::default()).is_none());
        // Nothing to watch.
        assert!(Judge::new(&[CROSS], 0, 1, &Design::default()).is_none());
        assert!(Judge::new(&[STAYS], 1, 0, &Design::default()).is_none());
        for bad in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            let stays = |limit, at| PassRule::LoadStays { load: 0, limit, at };
            for rule in [
                PassRule::VehiclesCross { within: bad },
                stays(bad, 1.0),
                stays(1.0, bad),
                budget(bad),
            ] {
                assert!(
                    Judge::new(&[STAYS, rule], 1, 1, &Design::default()).is_none(),
                    "{rule:?}"
                );
            }
        }
    }
}
