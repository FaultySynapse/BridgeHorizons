//! Optional things to aim for in a scenario, beyond its main goal.

use serde::{Deserialize, Serialize};

use crate::{MaterialId, Structure, Verdict};

/// One optional achievement. Each scenario lists its own, with its own numbers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Achievement {
    /// The structure costs no more than this, in game currency.
    CostsAtMost { cost: f64 },
    /// Nothing got within this share of its limit before the main goal was decided. With 0.1, no
    /// stress went past 90% of what the material can take. Steel has reached its limit when it
    /// starts to stretch for good, and not only when it snaps.
    KeepsClearOfFailure { margin: f64 },
    /// Every member is made of one of these.
    MadeOnlyOf { materials: Vec<MaterialId> },
}

/// How a design is doing on one achievement.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Standing {
    /// The design does not rule it out, but a test has to meet the main goal first.
    Possible,
    Earned,
    Missed,
}

/// What a test has shown so far.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TestSoFar {
    /// Whether the main goal is met.
    pub verdict: Verdict,
    /// The most that anything has been stressed until the verdict, as a share of what it can take.
    pub peak_stress: f64,
}

impl Achievement {
    /// Whether this could be earned at all.
    pub fn is_usable(&self) -> bool {
        match self {
            Self::CostsAtMost { cost } => cost.is_finite() && *cost > 0.0,
            Self::KeepsClearOfFailure { margin } => *margin > 0.0 && *margin < 1.0,
            Self::MadeOnlyOf { materials } => !materials.is_empty(),
        }
    }

    /// `cost` is that of the structure. Leave out the test while building.
    ///
    /// An achievement that the design already rules out is missed before any test.
    pub fn standing(&self, structure: &Structure, cost: f64, test: Option<&TestSoFar>) -> Standing {
        let within_reach = match self {
            // Players see whole amounts, and what they see has to agree with this.
            Self::CostsAtMost { cost: target } => cost.round() <= *target,
            Self::KeepsClearOfFailure { margin } => {
                test.is_none_or(|test| test.peak_stress <= 1.0 - margin)
            }
            Self::MadeOnlyOf { materials } => {
                (structure.members.iter()).all(|m| materials.contains(&m.material))
            }
        };
        match test.map(|test| test.verdict) {
            _ if !within_reach => Standing::Missed,
            None | Some(Verdict::Undecided) => Standing::Possible,
            Some(Verdict::Passed) => Standing::Earned,
            Some(Verdict::Failed) => Standing::Missed,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CurveType, Member};

    fn made_of(materials: &[MaterialId]) -> Structure {
        let member = |&material| Member {
            material,
            curve: CurveType::Straight,
            stations: vec![],
        };
        Structure::from(materials.iter().map(member).collect::<Vec<_>>())
    }

    fn test(verdict: Verdict, peak_stress: f64) -> Option<TestSoFar> {
        Some(TestSoFar {
            verdict,
            peak_stress,
        })
    }

    #[test]
    fn a_cost_target_may_be_reached_but_not_passed() {
        let target = Achievement::CostsAtMost { cost: 500.0 };
        let standing = |cost| {
            let passed = test(Verdict::Passed, 0.5);
            target.standing(&Structure::default(), cost, passed.as_ref())
        };
        assert_eq!(standing(500.0), Standing::Earned);
        // Shown as 500.
        assert_eq!(standing(500.4), Standing::Earned);
        assert_eq!(standing(500.6), Standing::Missed);
    }

    #[test]
    fn the_margin_is_kept_only_below_the_limit_less_the_margin() {
        let clear = Achievement::KeepsClearOfFailure { margin: 0.1 };
        let standing = |peak| {
            let passed = test(Verdict::Passed, peak);
            clear.standing(&Structure::default(), 0.0, passed.as_ref())
        };
        assert_eq!(standing(0.89), Standing::Earned);
        assert_eq!(standing(0.91), Standing::Missed);
        // Broke, and still passed.
        assert_eq!(standing(f64::INFINITY), Standing::Missed);
    }

    #[test]
    fn one_member_of_another_material_is_enough_to_miss() {
        use MaterialId::{Concrete, Steel, Timber};
        let wood = Achievement::MadeOnlyOf {
            materials: vec![Timber],
        };
        let no_steel = Achievement::MadeOnlyOf {
            materials: vec![Timber, Concrete],
        };
        let standing = |achievement: &Achievement, materials: &[MaterialId]| {
            let passed = test(Verdict::Passed, 0.5);
            achievement.standing(&made_of(materials), 0.0, passed.as_ref())
        };
        assert_eq!(standing(&wood, &[Timber, Timber]), Standing::Earned);
        assert_eq!(standing(&wood, &[Timber, Concrete]), Standing::Missed);
        assert_eq!(standing(&no_steel, &[Timber, Concrete]), Standing::Earned);
        assert_eq!(standing(&no_steel, &[Timber, Steel]), Standing::Missed);
    }

    #[test]
    fn nothing_is_earned_without_the_main_goal() {
        for achievement in [
            Achievement::CostsAtMost { cost: 500.0 },
            Achievement::KeepsClearOfFailure { margin: 0.1 },
            Achievement::MadeOnlyOf {
                materials: vec![MaterialId::Timber],
            },
        ] {
            let standing = |test: Option<TestSoFar>| {
                achievement.standing(&made_of(&[MaterialId::Timber]), 100.0, test.as_ref())
            };
            assert_eq!(standing(None), Standing::Possible);
            assert_eq!(standing(test(Verdict::Undecided, 0.5)), Standing::Possible);
            assert_eq!(standing(test(Verdict::Failed, 0.5)), Standing::Missed);
            assert_eq!(standing(test(Verdict::Passed, 0.5)), Standing::Earned);
        }
    }

    #[test]
    fn says_while_building_what_the_design_rules_out() {
        let target = Achievement::CostsAtMost { cost: 500.0 };
        let structure = made_of(&[MaterialId::Steel]);
        assert_eq!(target.standing(&structure, 501.0, None), Standing::Missed);
    }

    #[test]
    fn achievements_that_cannot_be_earned_are_not_usable() {
        let costs = |cost| Achievement::CostsAtMost { cost };
        let clear = |margin| Achievement::KeepsClearOfFailure { margin };
        let only = |materials| Achievement::MadeOnlyOf { materials };
        for good in [costs(1.0), clear(0.1), only(vec![MaterialId::Steel])] {
            assert!(good.is_usable(), "{good:?}");
        }
        for bad in [
            costs(0.0),
            costs(f64::NAN),
            costs(f64::INFINITY),
            clear(0.0),
            clear(1.0),
            clear(f64::NAN),
            only(vec![]),
        ] {
            assert!(!bad.is_usable(), "{bad:?}");
        }
    }
}
