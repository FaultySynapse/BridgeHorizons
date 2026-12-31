use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MaterialId {
    Steel,
    Concrete,
    Timber,
    /// Steel rope.
    Cable,
    /// Firm, wet clay. Only the ground is made of this and the ones below.
    Soil,
    /// Soft mud, as rivers leave it.
    Silt,
    Rock,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Material {
    /// kg/m³
    pub density: f64,
    /// Pa
    pub youngs_modulus: f64,
    pub poisson_ratio: f64,
    /// The most stress it can take in tension and in compression, both positive. Pa
    pub tensile_strength: f64,
    pub compressive_strength: f64,
    /// Whether it goes slack instead of taking a push along it. What bolts press on is still judged by
    /// its strength in compression.
    pub only_pulls: bool,
    /// How much it stretches for good at its strength before it breaks, such as 0.1 for 10%.
    /// Zero if it snaps at once.
    pub ductility: f64,
    /// The shear stress at which it slides along itself, if it is ground that does. Pa
    pub slides_at: Option<f64>,
    /// The usual price, in game currency per m³. A scenario can change it with its
    /// [`Supply`](crate::Supply).
    pub cost_per_volume: f64,
}

/// Pa
const SOIL_STRENGTH: f64 = 40e3;
/// Pa
const SILT_STRENGTH: f64 = 15e3;

impl MaterialId {
    /// PLACEHOLDER: typical textbook stiffness, strength and density, with untuned costs. Steel
    /// stretches less than it really would.
    pub fn properties(self) -> Material {
        match self {
            Self::Steel => Material {
                density: 7850.0,
                youngs_modulus: 200e9,
                poisson_ratio: 0.3,
                tensile_strength: 250e6,
                compressive_strength: 250e6,
                only_pulls: false,
                ductility: 0.05,
                slides_at: None,
                cost_per_volume: 1000.0,
            },
            Self::Concrete => Material {
                density: 2400.0,
                youngs_modulus: 30e9,
                poisson_ratio: 0.2,
                tensile_strength: 3e6,
                compressive_strength: 30e6,
                only_pulls: false,
                ductility: 0.0,
                slides_at: None,
                cost_per_volume: 100.0,
            },
            Self::Timber => Material {
                density: 500.0,
                youngs_modulus: 11e9,
                poisson_ratio: 0.35,
                tensile_strength: 20e6,
                compressive_strength: 20e6,
                only_pulls: false,
                ductility: 0.0,
                slides_at: None,
                cost_per_volume: 200.0,
            },
            // PLACEHOLDER: like wire rope, which stretches more than solid steel. v only said that it is
            // cheaper than steel and is not pushed. See issue #166.
            Self::Cable => Material {
                density: 7850.0,
                youngs_modulus: 160e9,
                poisson_ratio: 0.3,
                tensile_strength: 1000e6,
                compressive_strength: 1000e6,
                only_pulls: true,
                ductility: 0.0,
                slides_at: None,
                cost_per_volume: 600.0,
            },
            // PLACEHOLDER: soft to medium clay. A column of it that nothing holds at its sides takes twice
            // its shear strength.
            Self::Soil => Material {
                density: 1800.0,
                youngs_modulus: 20e6,
                poisson_ratio: 0.45,
                tensile_strength: 2.0 * SOIL_STRENGTH,
                compressive_strength: 2.0 * SOIL_STRENGTH,
                only_pulls: false,
                ductility: 0.0,
                slides_at: Some(SOIL_STRENGTH),
                cost_per_volume: 0.0,
            },
            // PLACEHOLDER: soft silt. Weak enough that a heavy pier needs a wide foot on it, or piles
            // through it.
            Self::Silt => Material {
                density: 1700.0,
                youngs_modulus: 8e6,
                poisson_ratio: 0.45,
                tensile_strength: 2.0 * SILT_STRENGTH,
                compressive_strength: 2.0 * SILT_STRENGTH,
                only_pulls: false,
                ductility: 0.0,
                slides_at: Some(SILT_STRENGTH),
                cost_per_volume: 0.0,
            },
            // PLACEHOLDER: sound granite with few cracks, which takes more than concrete in every way.
            Self::Rock => Material {
                density: 2600.0,
                youngs_modulus: 40e9,
                poisson_ratio: 0.25,
                tensile_strength: 6e6,
                compressive_strength: 80e6,
                only_pulls: false,
                ductility: 0.0,
                slides_at: None,
                cost_per_volume: 0.0,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cable_costs_less_than_steel_and_holds_no_less() {
        let [cable, steel] = [MaterialId::Cable, MaterialId::Steel].map(MaterialId::properties);
        assert!(cable.cost_per_volume < steel.cost_per_volume);
        assert!(cable.tensile_strength >= steel.tensile_strength);
        assert!(cable.only_pulls && !steel.only_pulls);
    }
}
