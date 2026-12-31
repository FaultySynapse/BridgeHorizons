use serde::Serialize;

use crate::{Bond, JointType, Material, MaterialId};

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
    #[serde(flatten)]
    pub properties: Material,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JointEntry {
    pub joint: JointType,
    /// Game currency for each cubic metre that the two share.
    pub cost_per_volume: f64,
}

impl Handbook {
    pub fn new() -> Self {
        let entry = |id: MaterialId| MaterialEntry {
            id,
            properties: id.properties(),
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
                    cost_per_volume: joint.cost_per_volume(),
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
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_it_says_of_bonds_holds_for_every_pair_of_materials() {
        let book = Handbook::new();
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
