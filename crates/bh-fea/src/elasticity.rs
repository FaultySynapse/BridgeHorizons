use std::fmt;

/// In-plane stress components in pascals. Tension is positive.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stress {
    pub xx: f64,
    pub yy: f64,
    pub xy: f64,
}

/// In the order xx, yy, xy, to add up and average.
impl From<Stress> for [f64; 3] {
    fn from(Stress { xx, yy, xy }: Stress) -> Self {
        [xx, yy, xy]
    }
}

impl From<[f64; 3]> for Stress {
    fn from([xx, yy, xy]: [f64; 3]) -> Self {
        Self { xx, yy, xy }
    }
}

/// In-plane strain components. `gamma_xy` is engineering shear strain.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Strain {
    pub xx: f64,
    pub yy: f64,
    pub gamma_xy: f64,
}

/// In the order xx, yy, xy, to add up and average.
impl From<Strain> for [f64; 3] {
    fn from(Strain { xx, yy, gamma_xy }: Strain) -> Self {
        [xx, yy, gamma_xy]
    }
}

impl From<[f64; 3]> for Strain {
    fn from([xx, yy, gamma_xy]: [f64; 3]) -> Self {
        Self { xx, yy, gamma_xy }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ElasticityError {
    YoungsModulus,
    PoissonRatio,
}

impl fmt::Display for ElasticityError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::YoungsModulus => "Young's modulus must be positive and finite",
            Self::PoissonRatio => "Poisson's ratio must be between -1 and 0.5",
        })
    }
}

impl std::error::Error for ElasticityError {}

/// Linear isotropic elastic material, free to change its thickness (plane stress) unless said otherwise.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IsotropicElastic {
    youngs_modulus: f64,
    poisson_ratio: f64,
}

impl IsotropicElastic {
    pub fn new(youngs_modulus: f64, poisson_ratio: f64) -> Result<Self, ElasticityError> {
        if !(youngs_modulus.is_finite() && youngs_modulus > 0.0) {
            return Err(ElasticityError::YoungsModulus);
        }
        if !(poisson_ratio > -1.0 && poisson_ratio < 0.5) {
            return Err(ElasticityError::PoissonRatio);
        }
        Ok(Self {
            youngs_modulus,
            poisson_ratio,
        })
    }

    /// One that its surroundings keep from changing its thickness (plane strain), like a slice of the
    /// ground. In the plane it behaves as a stiffer material that is free to.
    pub fn in_plane_strain(
        youngs_modulus: f64,
        poisson_ratio: f64,
    ) -> Result<Self, ElasticityError> {
        let free = Self::new(youngs_modulus, poisson_ratio)?;
        Ok(Self {
            youngs_modulus: free.youngs_modulus / (1.0 - poisson_ratio * poisson_ratio),
            poisson_ratio: poisson_ratio / (1.0 - poisson_ratio),
        })
    }

    /// In the plane, so higher than that of the material itself if it was made for plane strain.
    pub fn youngs_modulus(&self) -> f64 {
        self.youngs_modulus
    }

    /// Plane-stress constitutive law: stress from strain.
    pub fn stress(&self, strain: Strain) -> Stress {
        let (e, nu) = (self.youngs_modulus, self.poisson_ratio);
        let c = e / (1.0 - nu * nu);
        Stress {
            xx: c * (strain.xx + nu * strain.yy),
            yy: c * (nu * strain.xx + strain.yy),
            xy: e / (2.0 * (1.0 + nu)) * strain.gamma_xy,
        }
    }
}

impl Stress {
    pub(crate) fn plus(self, other: Self) -> Self {
        Self {
            xx: self.xx + other.xx,
            yy: self.yy + other.yy,
            xy: self.xy + other.xy,
        }
    }

    /// The greatest shear stress on any line in the plane.
    pub fn most_shear(&self) -> f64 {
        crate::length([(self.xx - self.yy) / 2.0, self.xy])
    }

    /// Von Mises equivalent stress for plane stress.
    pub fn von_mises(&self) -> f64 {
        (self.xx * self.xx - self.xx * self.yy + self.yy * self.yy + 3.0 * self.xy * self.xy).sqrt()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const E: f64 = 200e9;
    const NU: f64 = 0.3;

    fn assert_close(actual: f64, expected: f64) {
        let scale = expected.abs().max(1.0);
        assert!(
            (actual - expected).abs() / scale < 1e-9,
            "expected {expected}, got {actual}"
        );
    }

    #[test]
    fn uniaxial_strain_state_recovers_hookes_law() {
        let applied = 100e6;
        let strain = Strain {
            xx: applied / E,
            yy: -NU * applied / E,
            gamma_xy: 0.0,
        };
        let stress = IsotropicElastic::new(E, NU).unwrap().stress(strain);
        assert_close(stress.xx, applied);
        assert_close(stress.yy, 0.0);
        assert_close(stress.von_mises(), applied);
    }

    #[test]
    fn pure_shear_matches_shear_modulus() {
        let gamma = 1e-3;
        let stress = IsotropicElastic::new(E, NU).unwrap().stress(Strain {
            xx: 0.0,
            yy: 0.0,
            gamma_xy: gamma,
        });
        let tau = E / (2.0 * (1.0 + NU)) * gamma;
        assert_close(stress.xy, tau);
        assert_close(stress.von_mises(), 3f64.sqrt() * tau);
    }

    #[test]
    fn a_slice_that_keeps_its_thickness_matches_hookes_law_in_three_directions() {
        let stress = IsotropicElastic::in_plane_strain(E, NU)
            .unwrap()
            .stress(Strain {
                xx: 1e-3,
                yy: 0.0,
                gamma_xy: 1e-3,
            });
        let c = E / ((1.0 + NU) * (1.0 - 2.0 * NU)) * 1e-3;
        assert_close(stress.xx, c * (1.0 - NU));
        assert_close(stress.yy, c * NU);
        assert_close(stress.xy, E / (2.0 * (1.0 + NU)) * 1e-3);
    }

    #[test]
    fn rejects_unphysical_constants() {
        assert_eq!(
            IsotropicElastic::new(0.0, NU),
            Err(ElasticityError::YoungsModulus)
        );
        assert_eq!(
            IsotropicElastic::new(E, f64::NAN),
            Err(ElasticityError::PoissonRatio)
        );
    }
}
