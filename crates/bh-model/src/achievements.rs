//! Optional things to aim for in a scenario, beyond its main goal.

use serde::{Deserialize, Serialize};

use crate::joint::bodies;
use crate::rules::is_within;
use crate::{JointType, MaterialId, ModelError, Outline, Site, Structure, Verdict, joints};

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
    /// No joint is of this type, however it is set up. Joints with the ground count, as they do in
    /// the price, and so do joints that are of this type by default.
    WithoutJoints { joint: JointType },
}

/// What the rules of a scenario look at in a structure.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Design {
    /// In game currency.
    pub cost: f64,
    /// That of each member that is not trimmed away entirely.
    pub materials: Vec<MaterialId>,
    /// Every joint, also with the ground.
    pub joints: Vec<JointType>,
    /// The pieces that trimming leaves of all members.
    pub outlines: Vec<Outline>,
}

impl Design {
    /// `cost` is that of the structure, from [`structure_cost`](crate::structure_cost).
    pub fn new(structure: &Structure, site: &Site, cost: f64) -> Result<Self, ModelError> {
        let joints = joints(structure, site)?;
        let mut members = bodies(structure, site)?;
        members.truncate(structure.members.len());
        Ok(Self {
            cost,
            materials: (members.iter())
                .filter(|body| !body.is_empty())
                .map(|body| body.material)
                .collect(),
            joints: joints.iter().map(|joint| joint.joint).collect(),
            outlines: (members.into_iter())
                .flat_map(|body| body.outlines)
                .collect(),
        })
    }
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
            Self::WithoutJoints { .. } => true,
        }
    }

    /// Leave out the test while building.
    ///
    /// An achievement that the design already rules out is missed before any test.
    pub fn standing(&self, design: &Design, test: Option<&TestSoFar>) -> Standing {
        let within_reach = match self {
            Self::CostsAtMost { cost: target } => is_within(design.cost, *target),
            Self::KeepsClearOfFailure { margin } => {
                test.is_none_or(|test| test.peak_stress <= 1.0 - margin)
            }
            Self::MadeOnlyOf { materials } => {
                (design.materials.iter()).all(|material| materials.contains(material))
            }
            Self::WithoutJoints { joint } => {
                !(design.joints.iter()).any(|other| other.is_same_type(*joint))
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
    use crate::{Anchor, CurveType, JointSetting, Member, PartId, Placement, Point, Station};

    const NO_BOLTS: Achievement = Achievement::WithoutJoints {
        joint: JointType::Bolted,
    };

    fn made_of(materials: &[MaterialId]) -> Design {
        Design {
            materials: materials.to_vec(),
            ..Design::default()
        }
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
            let design = Design {
                cost,
                ..Design::default()
            };
            target.standing(&design, passed.as_ref())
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
            clear.standing(&Design::default(), passed.as_ref())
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
            achievement.standing(&made_of(materials), passed.as_ref())
        };
        assert_eq!(standing(&wood, &[Timber, Timber]), Standing::Earned);
        assert_eq!(standing(&wood, &[Timber, Concrete]), Standing::Missed);
        assert_eq!(standing(&no_steel, &[Timber, Concrete]), Standing::Earned);
        assert_eq!(standing(&no_steel, &[Timber, Steel]), Standing::Missed);
    }

    #[test]
    fn a_joint_of_the_type_is_enough_to_miss_even_with_the_ground_or_by_default() {
        let level = |material, from: f64, to: f64| Member {
            road: false,
            placement: Placement::default(),
            material,
            curve: CurveType::Straight,
            stations: [from, to]
                .map(|x| Station {
                    position: Point { x, y: 0.0 },
                    height: 1.0,
                })
                .to_vec(),
        };
        let site = Site {
            anchors: vec![Anchor {
                body: level(MaterialId::Concrete, -5.0, 1.0),
                goes_on: None,
            }],
            ..Site::default()
        };
        let standing = |second: MaterialId, choices: &[(PartId, JointType)]| {
            let setting = |&(other, joint): &(PartId, JointType)| JointSetting {
                between: [PartId::Member(0), other],
                near: Point { x: 0.0, y: 0.0 },
                joint,
            };
            let structure = Structure {
                members: vec![
                    level(MaterialId::Concrete, 0.0, 6.0),
                    level(second, 5.0, 10.0),
                ],
                joints: choices.iter().map(setting).collect(),
                ..Structure::default()
            };
            let design = Design::new(&structure, &site, 0.0).unwrap();
            assert_eq!(design.joints.len(), 2);
            NO_BOLTS.standing(&design, None)
        };
        use MaterialId::{Concrete, Timber};
        let (member, ground) = (PartId::Member(1), PartId::Anchor(0));
        assert_eq!(standing(Concrete, &[]), Standing::Possible);
        assert_eq!(standing(Timber, &[]), Standing::Missed);
        assert_eq!(
            standing(Timber, &[(member, JointType::Separate)]),
            Standing::Possible
        );
        let bolted = [(ground, JointType::Bolted)];
        assert_eq!(standing(Concrete, &bolted), Standing::Missed);
    }

    #[test]
    fn a_sliding_joint_counts_whatever_it_keeps() {
        let no_slides = Achievement::WithoutJoints {
            joint: JointType::Slide { kept: None },
        };
        let kept = Some(PartId::Member(1));
        let design = Design {
            joints: vec![JointType::Slide { kept }],
            ..Design::default()
        };
        assert_eq!(no_slides.standing(&design, None), Standing::Missed);
        assert_eq!(NO_BOLTS.standing(&design, None), Standing::Possible);
    }

    #[test]
    fn nothing_is_earned_without_the_main_goal() {
        for achievement in [
            Achievement::CostsAtMost { cost: 500.0 },
            Achievement::KeepsClearOfFailure { margin: 0.1 },
            Achievement::MadeOnlyOf {
                materials: vec![MaterialId::Timber],
            },
            NO_BOLTS,
        ] {
            let standing = |test: Option<TestSoFar>| {
                achievement.standing(&made_of(&[MaterialId::Timber]), test.as_ref())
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
        let design = Design {
            cost: 501.0,
            ..Design::default()
        };
        assert_eq!(target.standing(&design, None), Standing::Missed);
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

    #[test]
    fn what_is_trimmed_away_is_not_in_the_outlines() {
        let beam = |from: (f64, f64), to: (f64, f64)| Member {
            material: MaterialId::Timber,
            curve: CurveType::Straight,
            stations: [from, to]
                .map(|(x, y)| Station {
                    position: Point { x, y },
                    height: 0.5,
                })
                .to_vec(),
            road: false,
            placement: Placement::Centred,
        };
        let mut structure = Structure {
            members: vec![beam((-5.0, 0.0), (5.0, 0.0)), beam((0.0, -4.0), (0.0, 2.0))],
            ..Structure::default()
        };
        let lowest = |structure: &Structure| {
            let design = Design::new(structure, &Site::default(), 0.0).unwrap();
            let bottoms = design.outlines.iter().map(|outline| outline.bounds().0.y);
            bottoms.fold(f64::INFINITY, f64::min)
        };
        assert!((lowest(&structure) + 4.0).abs() < 1e-6);
        let below = Point { x: 0.0, y: -3.0 };
        structure.trims = crate::toggle_trim(&structure, &Site::default(), 1, below).unwrap();
        assert!((lowest(&structure) + 0.25).abs() < 1e-6);
    }
}
