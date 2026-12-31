//! Ground that slides along itself once it is sheared too hard, as wet clay does under a footing.
//!
//! Tresca's rule in plane strain: the greatest shear stress in the plane has a limit, however hard
//! the ground is squeezed from all sides. That is how clay behaves while no water has time to leave
//! it. The push across the plane is taken to lie between the other two, as it does in a slide.

use crate::yielding::{Lasting, Response, Tangent, elastic_tangent};
use crate::{FeaError, IsotropicElastic, Strain, Stress};

/// How ground gives way.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shearing {
    /// The most shear stress it can take, in pascals: its undrained shear strength.
    pub strength: f64,
    /// How much more it takes for each unit of lasting shear, in pascals. A little of it lets a part
    /// that slides find a balance.
    pub hardening: f64,
}

impl Shearing {
    pub(crate) fn validate(&self) -> Result<(), FeaError> {
        let usable = |v: f64| v.is_finite() && v > 0.0;
        // Without any hardening, ground at its limit has no single answer.
        if usable(self.strength) && usable(self.hardening) {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }

    /// The stress at a strain, for a point that has sheared as `before` says.
    pub(crate) fn respond(
        &self,
        material: &IsotropicElastic,
        strain: Strain,
        before: &Lasting,
    ) -> Response {
        let [[along, across, _], _, [_, _, rigidity]] = elastic_tangent(material);
        let (pressure, mut tangent) = squeeze(f64::midpoint(along, across), strain);
        // The shear that there would be without any more sliding.
        let kept = |now: f64, gone: f64| rigidity * (now - gone);
        let uneven = kept(strain.xx - strain.yy, before.strain.xx - before.strain.yy);
        let xy = kept(strain.gamma_xy, before.strain.gamma_xy);
        let shear = uneven.hypot(xy);
        let limit = self.strength + self.hardening * before.amount;
        // Sliding changes only the shear, and not its direction, so the answer is exact. A point left
        // exactly on its limit springs back like any other, whatever rounding says.
        let slides = shear > limit * (1.0 + 1e-9);
        let slid = if slides {
            (shear - limit) / (rigidity + self.hardening)
        } else {
            0.0
        };
        // The share of the shear that is left, and how much more of it a longer stretch keeps.
        let (left, more) = if slides {
            let left = (shear - rigidity * slid) / shear;
            (left, self.hardening / (rigidity + self.hardening) - left)
        } else {
            (1.0, 0.0)
        };
        let stress = pressure.plus(Stress {
            xx: left * uneven,
            yy: -left * uneven,
            xy: left * xy,
        });
        let gone = (1.0 - left) / rigidity;
        let lasting = Lasting {
            strain: Strain {
                xx: before.strain.xx + gone * uneven / 2.0,
                yy: before.strain.yy - gone * uneven / 2.0,
                gamma_xy: before.strain.gamma_xy + gone * xy,
            },
            amount: before.amount + slid,
        };

        let [a, b] = if slides {
            [uneven / shear, xy / shear]
        } else {
            [0.0; 2]
        };
        let straight = rigidity * (left + more * a * a);
        let mixed = rigidity * more * a * b;
        let of_shear = [
            [straight, -straight, mixed],
            [-straight, straight, -mixed],
            [mixed, -mixed, rigidity * (left + more * b * b)],
        ];
        for (sum, more) in tangent
            .as_flattened_mut()
            .iter_mut()
            .zip(of_shear.as_flattened())
        {
            *sum += more;
        }
        Response {
            stress,
            tangent,
            lasting,
        }
    }
}

/// The stress of a change in area, and its slope. `stiffness` is the even stress for each unit of it.
///
/// Under a footing the pressure is several times the strength. So it has to act evenly on the ground
/// in the shape it has now. If it did so in the shape as built, a small shear would already turn
/// a good part of it into shear stress, and the ground would seem weaker than it is.
fn squeeze(stiffness: f64, strain: Strain) -> (Stress, Tangent) {
    /// Keeps numbers finite while a balance is still being looked for.
    const LEAST: f64 = 1e-6;
    let (xx, yy) = (1.0 + 2.0 * strain.xx, 1.0 + 2.0 * strain.yy);
    let xy = strain.gamma_xy;
    // The area now, as a share of that before. Its logarithm lets no element be squeezed to nothing.
    let area = (xx * yy - xy * xy).max(LEAST).sqrt();
    let per = stiffness * area.ln() / area;
    let slope = stiffness * (1.0 - area.ln()) / (area * area * area);
    let normal = [yy, xx, -xy];
    let mut tangent = normal.map(|a| normal.map(|b| slope * a * b));
    tangent[0][1] += 2.0 * per;
    tangent[1][0] += 2.0 * per;
    tangent[2][2] -= per;
    (Stress::from(normal.map(|n| per * n)), tangent)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::yielding::UNYIELDED;

    const SHEARING: Shearing = Shearing {
        strength: 50e3,
        hardening: 20e3,
    };

    fn clay() -> IsotropicElastic {
        IsotropicElastic::in_plane_strain(20e6, 0.4).unwrap()
    }

    fn strain([xx, yy, gamma_xy]: [f64; 3]) -> Strain {
        Strain { xx, yy, gamma_xy }
    }

    #[test]
    fn shear_stays_on_its_limit() {
        for e in [[2e-2, 0.0, 0.0], [0.0, 0.0, -5e-2], [-2e-2, 1e-2, 3e-2]] {
            let r = SHEARING.respond(&clay(), strain(e), &UNYIELDED);
            let (pressure, _) = squeeze(1.0, strain(e));
            let even = (r.stress.xx + r.stress.yy) / (pressure.xx + pressure.yy);
            let even = if even.is_finite() { even } else { 0.0 };
            let shear = Stress {
                xx: r.stress.xx - even * pressure.xx,
                yy: r.stress.yy - even * pressure.yy,
                xy: r.stress.xy - even * pressure.xy,
            };
            let limit = SHEARING.strength + SHEARING.hardening * r.lasting.amount;
            assert!((shear.most_shear() / limit - 1.0).abs() < 1e-6, "{e:?}");
            // Sliding keeps the area.
            assert!((r.lasting.strain.xx + r.lasting.strain.yy).abs() < 1e-12);
        }
    }

    #[test]
    fn small_strains_give_hookes_law_and_even_pressure_never_slides() {
        let e = strain([1e-6, -2e-6, 3e-6]);
        let r = SHEARING.respond(&clay(), e, &UNYIELDED);
        let expected = <[f64; 3]>::from(clay().stress(e));
        for (a, b) in <[f64; 3]>::from(r.stress).into_iter().zip(expected) {
            assert!((a - b).abs() < 1e-4 * 20.0, "{a} {b}");
        }
        assert_eq!(r.lasting, UNYIELDED);
        let squeezed = SHEARING.respond(&clay(), strain([-0.1, -0.1, 0.0]), &UNYIELDED);
        assert_eq!(squeezed.lasting, UNYIELDED);
    }

    #[test]
    fn tangent_is_the_slope_of_stress() {
        let before = SHEARING
            .respond(&clay(), strain([0.01, -0.02, 0.03]), &UNYIELDED)
            .lasting;
        for at in [[0.001, 0.0, 0.0], [0.03, 0.002, -0.04], [-0.05, 0.0, 0.09]] {
            let tangent = SHEARING.respond(&clay(), strain(at), &before).tangent;
            let h = 1e-7;
            for column in 0..3 {
                let nudged = |by: f64| {
                    let mut e = at;
                    e[column] += by;
                    <[f64; 3]>::from(SHEARING.respond(&clay(), strain(e), &before).stress)
                };
                let (low, high) = (nudged(-h), nudged(h));
                for row in 0..3 {
                    let slope = (high[row] - low[row]) / (2.0 * h);
                    let error = (tangent[row][column] - slope).abs();
                    assert!(error < 1e-5 * 20e6, "{at:?} {row} {column}: {error}");
                }
            }
        }
    }
}
