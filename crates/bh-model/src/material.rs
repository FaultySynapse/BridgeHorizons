use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MaterialId {
    Steel,
    Concrete,
    Timber,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Material {
    /// kg/m³
    pub density: f64,
    /// Pa
    pub youngs_modulus: f64,
    pub poisson_ratio: f64,
    /// Game currency per m³
    pub cost_per_volume: f64,
}

impl MaterialId {
    /// PLACEHOLDER: typical textbook stiffness and density, with untuned costs.
    pub fn properties(self) -> Material {
        match self {
            Self::Steel => Material {
                density: 7850.0,
                youngs_modulus: 200e9,
                poisson_ratio: 0.3,
                cost_per_volume: 1000.0,
            },
            Self::Concrete => Material {
                density: 2400.0,
                youngs_modulus: 30e9,
                poisson_ratio: 0.2,
                cost_per_volume: 100.0,
            },
            Self::Timber => Material {
                density: 500.0,
                youngs_modulus: 11e9,
                poisson_ratio: 0.35,
                cost_per_volume: 200.0,
            },
        }
    }
}
