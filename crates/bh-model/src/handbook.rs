use serde::Serialize;

use crate::{Bond, JointType, Material, MaterialId, Supply};

/// The numbers behind materials and joints, for the player to look up. They are those that the game
/// counts with, so that a manual can never be out of date.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Handbook {
    /// What can be built with.
    pub materials: Vec<MaterialEntry>,
    /// What only the ground is made of.
    pub ground: Vec<MaterialEntry>,
    pub joints: Vec<JointEntry>,
    /// How much each square metre of glued edge holds, but for soft ground, which only holds as much as it
    /// can take itself. Pa
    pub glue_strength: f64,
    /// The same for the bolts between a member and the seat that it has in hard ground. Pa
    pub anchor_bolt_strength: f64,
    /// How long the overlap of two bolted members is that holds as much as the weaker material can
    /// take when it is pushed, in metres.
    pub full_strength_overlap: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct MaterialEntry {
    pub id: MaterialId,
    /// With the price that it has on the site.
    #[serde(flatten)]
    pub properties: Material,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JointEntry {
    pub joint: JointType,
    /// Game currency for each cubic metre that the two share.
    pub cost_per_volume: f64,
    /// Whether parts can be joined by it on the site.
    pub is_available: bool,
}

impl Handbook {
    /// With the prices and joints of a site.
    pub fn new(supply: &Supply) -> Self {
        let entry = |id: MaterialId| MaterialEntry {
            id,
            properties: Material {
                cost_per_volume: supply.material_price(id),
                ..id.properties()
            },
        };
        let materials = [
            MaterialId::Steel,
            MaterialId::Concrete,
            MaterialId::Timber,
            MaterialId::Cable,
        ];
        let ground = [MaterialId::Soil, MaterialId::Silt, MaterialId::Rock];
        let joints = [
            JointType::Merged,
            JointType::Bolted,
            JointType::Glued { kept: None },
            JointType::Slide { kept: None },
            JointType::Separate,
        ];
        Self {
            materials: materials.map(entry).to_vec(),
            ground: ground.map(entry).to_vec(),
            joints: joints
                .map(|joint| JointEntry {
                    joint,
                    cost_per_volume: supply.joint_price(joint),
                    is_available: supply.has_joint(joint),
                })
                .to_vec(),
            glue_strength: Bond::GLUE.strength,
            anchor_bolt_strength: Bond::ANCHOR_BOLTS.strength,
            full_strength_overlap: 1.0 / Bond::BOLTS_PER_METRE,
        }
    }
}

impl Default for Handbook {
    fn default() -> Self {
        Self::new(&Supply::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Fastening, JointKind};

    #[test]
    fn it_has_the_prices_and_joints_of_the_site() {
        let supply = Supply {
            materials: [(MaterialId::Steel, 0.5)].into(),
            joints: [(JointKind::Bolted, 3.0)].into(),
            without_joints: vec![Fastening::Glued],
        };
        let (usual, here) = (Handbook::default(), Handbook::new(&supply));
        let share = |here: f64, usual: f64| if usual > 0.0 { here / usual } else { 1.0 };
        for (entry, usual) in here.materials.iter().zip(&usual.materials) {
            let price = |entry: &MaterialEntry| entry.properties.cost_per_volume;
            let wanted = if entry.id == MaterialId::Steel {
                0.5
            } else {
                1.0
            };
            assert_eq!(share(price(entry), price(usual)), wanted);
        }
        for (entry, usual) in here.joints.iter().zip(&usual.joints) {
            let kind = entry.joint.kind();
            let wanted = if kind == JointKind::Bolted { 3.0 } else { 1.0 };
            assert_eq!(share(entry.cost_per_volume, usual.cost_per_volume), wanted);
            assert_eq!(entry.is_available, kind != JointKind::Glued);
            assert!(usual.is_available);
        }
    }

    #[test]
    fn what_it_says_of_bonds_holds_for_every_pair_of_materials() {
        let book = Handbook::default();
        let of = |entries: &[MaterialEntry]| -> Vec<Material> {
            entries.iter().map(|entry| entry.properties).collect()
        };
        let (built, ground) = (of(&book.materials), of(&book.ground));
        for a in &built {
            for b in &built {
                assert_eq!(Bond::glue(a, b).strength, book.glue_strength);
                let weaker = a.compressive_strength.min(b.compressive_strength);
                let held = Bond::bolts(a, b).strength * book.full_strength_overlap;
                assert!((held / weaker - 1.0).abs() < 1e-12);
            }
            for under in &ground {
                let held = under.slides_at.unwrap_or(book.glue_strength);
                assert_eq!(Bond::glue(a, under).strength, held);
            }
        }
    }
}
