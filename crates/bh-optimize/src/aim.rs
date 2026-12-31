use bh_model::{
    Achievement, Design, JointSetting, JointType, MaterialId, PartId, Point, Standing, Structure,
    joints,
};

use crate::screen::Use;
use crate::{Brief, Tried};

/// What a safety margin asks for where the scenario has no achievement for one.
const MARGIN: f64 = 0.1;
/// How much a joint that is overloaded counts beside a member that is. Plain beams pass with bolts that
/// would take up to six times what they can, because they still lie on the banks when those let go.
const BONDS_MATTER: f64 = 0.2;

/// Something to find the cheapest design for: to pass, and maybe to earn one achievement as well.
#[derive(Debug, Clone)]
pub struct Aim {
    pub name: String,
    /// Nothing for just passing.
    pub achievement: Option<Achievement>,
}

/// To pass, and then each achievement that is not about cost. There is always one for a margin.
pub fn aims(brief: &Brief) -> Vec<Aim> {
    let mut achievements = brief.without_prices().achievements;
    if !(achievements.iter()).any(|a| matches!(a, Achievement::KeepsClearOfFailure { .. })) {
        achievements.push(Achievement::KeepsClearOfFailure { margin: MARGIN });
    }
    let pass = Aim {
        name: "Just passing".to_owned(),
        achievement: None,
    };
    let others = achievements.into_iter().map(|achievement| Aim {
        name: match &achievement {
            Achievement::KeepsClearOfFailure { margin } => {
                format!("{:.0}% clear of failure", margin * 100.0)
            }
            Achievement::MadeOnlyOf { materials } => format!("Only {materials:?}").to_lowercase(),
            Achievement::WithoutJoints { joint } => format!("No {joint:?} joints").to_lowercase(),
            Achievement::CostsAtMost { cost } => format!("At most {cost}"),
        },
        achievement: Some(achievement),
    });
    std::iter::once(pass).chain(others).collect()
}

impl Aim {
    /// Whether this design does it. `index` is where this aim is in [`aims`].
    pub fn is_met(&self, index: usize, tried: &Tried) -> bool {
        tried.passed && (index == 0 || tried.earned[index - 1])
    }

    pub fn allows(&self, material: MaterialId) -> bool {
        match &self.achievement {
            Some(Achievement::MadeOnlyOf { materials }) => materials.contains(&material),
            _ => true,
        }
    }

    /// How many times more a design uses than this allows. A vehicle that moves adds to that.
    pub fn load_factor(&self, used: Use) -> f64 {
        let factor = match self.achievement {
            Some(Achievement::KeepsClearOfFailure { margin }) => {
                used.solid.max(used.bonds) / (1.0 - margin)
            }
            _ => used.solid.max(used.bonds * BONDS_MATTER),
        };
        factor.max(used.clings * BONDS_MATTER)
    }

    /// The design with every joint that it rules out made of another type. `None` if it still rules
    /// the design out.
    pub fn comply(&self, brief: &Brief, mut design: Structure) -> Option<Structure> {
        let Some(achievement) = &self.achievement else {
            return Some(design);
        };
        if let Achievement::WithoutJoints { joint: ruled_out } = achievement {
            for joint in joints(&design, &brief.site).ok()? {
                if !joint.joint.is_same_type(*ruled_out) {
                    continue;
                }
                let holds = |choice: &&JointType| {
                    !choice.is_same_type(*ruled_out) && !choice.is_same_type(JointType::Separate)
                };
                let choice = *joint.choices.iter().find(holds)?;
                set_joint(&mut design, joint.between, joint.near, choice);
            }
        }
        // The cost has no part in this.
        let looks = Design::new(&design, &brief.site, 0.0).ok()?;
        (achievement.standing(&looks, None) != Standing::Missed).then_some(design)
    }
}

/// Makes the player's choice for one joint, in place of an earlier one.
pub(crate) fn set_joint(
    design: &mut Structure,
    between: [PartId; 2],
    near: Point,
    joint: JointType,
) {
    (design.joints).retain(|other| other.between != between || other.near != near);
    design.joints.push(JointSetting {
        between,
        near,
        joint,
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_joint_near_its_limit_matters_most_for_a_margin() {
        let aims = aims(&Brief::example());
        let [pass, margin] = &aims[..] else {
            panic!("{aims:?}")
        };
        // As for a thin beam on soil, which passes although its joints give way.
        let used = Use {
            solid: 0.6,
            bonds: 3.0,
            clings: 0.0,
        };
        assert!((pass.load_factor(used) - 0.6).abs() < 1e-9);
        assert!((margin.load_factor(used) - 3.0 / 0.9).abs() < 1e-9);
        // Soil that lets go of a pile harms neither.
        let on_soil = Use {
            solid: 0.6,
            bonds: 0.0,
            clings: 3.0,
        };
        assert!((margin.load_factor(on_soil) - 0.6 / 0.9).abs() < 1e-9);
    }
}
