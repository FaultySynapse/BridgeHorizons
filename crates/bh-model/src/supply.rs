use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{JointType, MaterialId};

/// What a scenario changes about prices and joints. By default everything is as usual.
///
/// Which materials are on offer is up to the app, because a member has to be of one of them before
/// it gets here.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Supply {
    /// The share of the usual price that a material costs here, such as 0.5 for half. Those left
    /// out have the usual price.
    pub materials: BTreeMap<MaterialId, f64>,
    /// The same for joints.
    pub joints: BTreeMap<JointKind, f64>,
    /// What parts cannot be joined by. Sliding and separate ones are always there, so that whatever
    /// else is missing, a member can still rest on the ground and pass another.
    pub without_joints: Vec<Fastening>,
}

/// A [`JointType`] without how it is set up.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JointKind {
    Merged,
    Bolted,
    Glued,
    Slide,
    Separate,
}

/// The joints that a scenario can do without.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Fastening {
    Merged,
    Bolted,
    Glued,
}

impl Supply {
    /// Game currency per m³.
    pub fn material_price(&self, material: MaterialId) -> f64 {
        let share = self.materials.get(&material).unwrap_or(&1.0);
        share * material.properties().cost_per_volume
    }

    /// Game currency for each cubic metre that a joint takes up: the area it covers, seen from the
    /// side, times the width of the structure.
    pub fn joint_price(&self, joint: JointType) -> f64 {
        let share = self.joints.get(&joint.kind()).unwrap_or(&1.0);
        share * joint.cost_per_volume()
    }

    /// Whether any type of joint has another price than usual.
    pub fn changes_joint_prices(&self) -> bool {
        self.joints.values().any(|&share| share != 1.0)
    }

    pub fn has_joint(&self, joint: JointType) -> bool {
        let fastening = match joint {
            JointType::Merged => Fastening::Merged,
            JointType::Bolted => Fastening::Bolted,
            JointType::Glued { .. } => Fastening::Glued,
            JointType::Slide { .. } | JointType::Separate => return true,
        };
        !self.without_joints.contains(&fastening)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLIDE: JointType = JointType::Slide { kept: None };

    #[test]
    fn only_what_is_named_differs_from_the_usual_price() {
        let usual = Supply::default();
        let supply = Supply {
            materials: BTreeMap::from([(MaterialId::Steel, 0.5)]),
            joints: BTreeMap::from([(JointKind::Bolted, 3.0)]),
            without_joints: vec![],
        };
        let steel = MaterialId::Steel.properties().cost_per_volume;
        assert_eq!(usual.material_price(MaterialId::Steel), steel);
        assert_eq!(supply.material_price(MaterialId::Steel), 0.5 * steel);
        assert_eq!(
            supply.material_price(MaterialId::Timber),
            usual.material_price(MaterialId::Timber)
        );
        assert_eq!(
            supply.joint_price(JointType::Bolted),
            3.0 * usual.joint_price(JointType::Bolted)
        );
        assert_eq!(supply.joint_price(SLIDE), usual.joint_price(SLIDE));
    }

    #[test]
    fn a_joint_is_there_unless_the_scenario_does_without() {
        let supply = Supply {
            without_joints: vec![Fastening::Glued],
            ..Supply::default()
        };
        assert!(!supply.has_joint(JointType::Glued { kept: None }));
        for joint in [
            JointType::Merged,
            JointType::Bolted,
            SLIDE,
            JointType::Separate,
        ] {
            assert!(supply.has_joint(joint));
        }
    }
}
