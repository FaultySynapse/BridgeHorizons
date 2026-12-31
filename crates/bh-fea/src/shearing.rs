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

/// The lasting shear from which it takes much more, as if the slide had run its course. Elements
/// that shear much further than this are too crooked to follow, and turn inside out.
///
/// PLACEHOLDER: with [`BRAKE`], it decides how deep something that is far too heavy sinks (#214).
const FREE: f64 = 0.5;
/// How much more it then takes for each unit of lasting shear, as a multiple of its strength.
const BRAKE: f64 = 5.0;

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

    /// The most shear stress it can take once it has slid by this much.
    fn limit(&self, amount: f64) -> f64 {
        let braked = (amount - FREE).max(0.0);
        self.strength + self.hardening * (amount - braked) + BRAKE * self.strength * braked
    }

    /// The stress at a strain, for a point that has sheared as `before` says.
    ///
    /// Shear is measured as Hencky does, by the logarithm of the stretch, from the shape that sliding
    /// has left. So the limit holds for the true stress however far the ground has slid. After Simo,
    /// "A framework for finite strain elastoplasticity", 1988.
    pub(crate) fn respond(
        &self,
        material: &IsotropicElastic,
        strain: Strain,
        before: &Lasting,
    ) -> Response {
        let [[along, across, _], _, [_, _, rigidity]] = elastic_tangent(material);
        let shape = Shape::new(strain);
        let (pressure, mut tangent) = shape.squeeze(f64::midpoint(along, across));

        let relaxed = relaxed(before);
        let stretch = shape.stretch(relaxed);
        let shear = stretch.shear;
        let limit = self.limit(before.amount);
        // A point left exactly on its limit springs back like any other, whatever rounding says.
        let slides = rigidity * shear > limit * (1.0 + 1e-9);
        let (slid, slope) = if slides {
            // Up to where the brake comes on, and from there on.
            let to =
                |hardening: f64, limit: f64| (rigidity * shear - limit) / (rigidity + hardening);
            let brake = BRAKE * self.strength;
            let freely = to(self.hardening, limit);
            let (slid, hardening) = if before.amount >= FREE {
                (to(brake, limit), brake)
            } else if before.amount + freely > FREE {
                // As if the brake had always been on, from a lower strength.
                let lower = self.limit(FREE) - brake * (FREE - before.amount);
                (to(brake, lower), brake)
            } else {
                (freely, self.hardening)
            };
            (slid, rigidity * hardening / (rigidity + hardening))
        } else {
            (0.0, rigidity)
        };
        let stress = rigidity * (shear - slid);

        // Per change in `stretch.sum`, which is twice the hyperbolic cosine of the shear, and how
        // that changes. Both have a limit where there is no shear.
        let (per, more) = if !slides && shear < 1e-3 {
            (rigidity / 2.0, -rigidity / 12.0)
        } else {
            let (sinh, cosh) = (shear.sinh(), shear.cosh());
            (
                stress / (2.0 * sinh),
                (slope * sinh - stress * cosh) / (4.0 * sinh * sinh * sinh),
            )
        };
        for (i, row) in tangent.iter_mut().enumerate() {
            for (j, sum) in row.iter_mut().enumerate() {
                *sum += per * stretch.bend[i][j] + more * stretch.slope[i] * stretch.slope[j];
            }
        }
        let lasting = if slides {
            let left = shear - slid;
            let share = left.sinh() / shear.sinh();
            let even = left.cosh() - share * shear.cosh();
            let relaxed =
                [0, 1, 2].map(|i| share * relaxed[i] + even * shape.normal[i] / shape.area);
            Lasting {
                strain: Strain {
                    xx: (1.0 - relaxed[0]) / 2.0,
                    yy: (1.0 - relaxed[1]) / 2.0,
                    gamma_xy: -relaxed[2],
                },
                amount: before.amount + slid,
            }
        } else {
            *before
        };
        Response {
            stress: pressure.plus(Stress::from(stretch.slope.map(|s| per * s))),
            tangent,
            lasting,
        }
    }

    /// The force on each area as it is now, in axes that turn with the ground.
    pub(crate) fn true_stress(
        &self,
        material: &IsotropicElastic,
        strain: Strain,
        before: &Lasting,
    ) -> Stress {
        let s = self.respond(material, strain, before).stress;
        let Shape { normal, area } = Shape::new(strain);
        // How far the ground is stretched along the axes, without its turn.
        let [yy, xx, minus_xy] = normal;
        let size = (xx + yy + 2.0 * area).sqrt();
        let [a, b, c] = [(xx + area) / size, (yy + area) / size, -minus_xy / size];
        Stress {
            xx: (a * a * s.xx + 2.0 * a * c * s.xy + c * c * s.yy) / area,
            yy: (c * c * s.xx + 2.0 * b * c * s.xy + b * b * s.yy) / area,
            xy: (a * c * s.xx + (a * b + c * c) * s.xy + b * c * s.yy) / area,
        }
    }
}

/// The shape that a point would spring back to: the inverse of its squared stretch, as xx, yy and
/// xy. Sliding keeps the area, but for rounding.
fn relaxed(lasting: &Lasting) -> [f64; 3] {
    let Strain { xx, yy, gamma_xy } = lasting.strain;
    let [xx, yy, xy] = [1.0 - 2.0 * xx, 1.0 - 2.0 * yy, -gamma_xy];
    let area = (xx * yy - xy * xy).max(LEAST).sqrt();
    [xx, yy, xy].map(|v| v / area)
}

/// Keeps numbers finite while a balance is still being looked for.
const LEAST: f64 = 1e-6;

/// What the area does as strains change, which are in the order xx, yy, xy.
struct Shape {
    /// The slope of half the squared area. Also the inverse of the squared stretch, times that.
    normal: [f64; 3],
    /// As a share of the area before.
    area: f64,
}

/// How `Shape::normal` changes with each strain.
const NORMAL_SLOPE: Tangent = [[0.0, 2.0, 0.0], [2.0, 0.0, 0.0], [0.0, 0.0, -1.0]];

struct Stretch {
    /// The elastic shear there would be without any more sliding.
    shear: f64,
    /// How twice its hyperbolic cosine changes with strain, once and twice.
    slope: [f64; 3],
    bend: Tangent,
}

impl Shape {
    fn new(strain: Strain) -> Self {
        let (xx, yy) = (1.0 + 2.0 * strain.xx, 1.0 + 2.0 * strain.yy);
        let xy = strain.gamma_xy;
        Self {
            normal: [yy, xx, -xy],
            area: (xx * yy - xy * xy).max(LEAST).sqrt(),
        }
    }

    /// The stress of a change in area, and its slope. `stiffness` is the even stress for each unit
    /// of it.
    ///
    /// Under a footing the pressure is several times the strength. So it has to act evenly on the
    /// ground in the shape it has now. If it did so in the shape as built, a small shear would already
    /// turn a good part of it into shear stress, and the ground would seem weaker than it is.
    fn squeeze(&self, stiffness: f64) -> (Stress, Tangent) {
        // A logarithm lets no element be squeezed to nothing.
        let (area, log) = (self.area, self.area.ln());
        let per = stiffness * log / area;
        let slope = stiffness * (1.0 - log) / (area * area * area);
        let tangent = std::array::from_fn(|i| {
            std::array::from_fn(|j| {
                slope * self.normal[i] * self.normal[j] + per * NORMAL_SLOPE[i][j]
            })
        });
        (Stress::from(self.normal.map(|n| per * n)), tangent)
    }

    fn stretch(&self, relaxed: [f64; 3]) -> Stretch {
        let [yy, xx, minus_xy] = self.normal;
        let along = relaxed.map(|r| 2.0 * r);
        let total = xx * relaxed[0] + yy * relaxed[1] - 2.0 * minus_xy * relaxed[2];
        let cubed = self.area.powi(3);
        let n = self.normal;
        let above = (total / self.area / 2.0 - 1.0).max(0.0);
        Stretch {
            shear: (above + (above * (above + 2.0)).sqrt()).ln_1p(),
            slope: [0, 1, 2].map(|i| along[i] / self.area - total * n[i] / cubed),
            bend: std::array::from_fn(|i| {
                std::array::from_fn(|j| {
                    (3.0 * total * n[i] * n[j] / (self.area * self.area)
                        - along[i] * n[j]
                        - n[i] * along[j]
                        - total * NORMAL_SLOPE[i][j])
                        / cubed
                })
            }),
        }
    }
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

    /// Layers that slide over each other, squeezed to a share of their area.
    fn slide(amount: f64, area: f64) -> Strain {
        strain([
            (area - 1.0) / 2.0,
            (area * (1.0 + amount * amount) - 1.0) / 2.0,
            area * amount,
        ])
    }

    #[test]
    fn true_shear_stays_on_its_limit_however_far_it_slides_and_is_squeezed() {
        for area in [0.99, 1.0] {
            let mut lasting = UNYIELDED;
            for step in 1..=300 {
                let to = slide(0.01 * f64::from(step), area);
                let stress = SHEARING.true_stress(&clay(), to, &lasting);
                lasting = SHEARING.respond(&clay(), to, &lasting).lasting;
                let limit = SHEARING.limit(lasting.amount) / area;
                assert!((stress.most_shear() / limit - 1.0).abs() < 1e-9, "{step}");
                // Sliding causes no pressure.
                let even = f64::midpoint(stress.xx, stress.yy);
                let stiffness = clay().stress(strain([0.5, 0.5, 0.0])).xx;
                assert!((even - stiffness * area.ln()).abs() < 1.0, "{step}");
            }
            // All but the elastic part, however many steps it took.
            assert!((lasting.amount / 3.0 - 1.0).abs() < 0.05, "{lasting:?}");
        }
    }

    #[test]
    fn small_strains_give_hookes_law_and_even_pressure_never_slides() {
        let e = strain([1e-6, -2e-6, 3e-6]);
        let r = SHEARING.respond(&clay(), e, &UNYIELDED);
        let expected = <[f64; 3]>::from(clay().stress(e));
        for (a, b) in <[f64; 3]>::from(r.stress).into_iter().zip(expected) {
            assert!((a - b).abs() < 1e-3, "{a} {b}");
        }
        assert_eq!(r.lasting, UNYIELDED);
        let squeezed = SHEARING.respond(&clay(), strain([-0.1, -0.1, 0.0]), &UNYIELDED);
        assert_eq!(squeezed.lasting, UNYIELDED);
    }

    #[test]
    fn it_springs_back_only_a_little() {
        let there = SHEARING.respond(&clay(), slide(0.5, 1.0), &UNYIELDED);
        let back = SHEARING.respond(&clay(), slide(0.498, 1.0), &there.lasting);
        assert_eq!(back.lasting, there.lasting);
        let stress = SHEARING.true_stress(&clay(), slide(0.498, 1.0), &there.lasting);
        assert!(stress.most_shear() < SHEARING.strength);
    }

    #[test]
    fn ground_that_is_weak_for_its_stiffness_keeps_to_its_limit() {
        let weak = Shearing {
            strength: 2e3,
            hardening: 100.0,
        };
        for amount in [4e-4, 8e-4, 2e-3] {
            let r = weak.respond(&clay(), slide(amount, 1.0), &UNYIELDED);
            let stress = weak.true_stress(&clay(), slide(amount, 1.0), &UNYIELDED);
            assert!((stress.most_shear() / weak.limit(r.lasting.amount) - 1.0).abs() < 1e-6);
        }
        check_tangent(&weak, slide(6e-4, 1.0), &UNYIELDED);
    }

    #[test]
    fn tangent_is_the_slope_of_stress() {
        let start = strain([0.01, -0.02, 0.03]);
        let before = SHEARING.respond(&clay(), start, &UNYIELDED).lasting;
        for at in [
            [0.0100001, -0.0199, 0.0301],
            [0.001, 0.0, 0.0],
            [0.03, 0.002, -0.04],
            [-0.05, 0.0, 0.09],
            [0.4, -0.1, 0.9],
        ] {
            check_tangent(&SHEARING, strain(at), &before);
        }
        // Where the brake was on already.
        let before = SHEARING
            .respond(&clay(), slide(0.8, 1.0), &UNYIELDED)
            .lasting;
        check_tangent(&SHEARING, slide(0.9, 1.0), &before);
    }

    #[track_caller]
    fn check_tangent(shearing: &Shearing, at: Strain, before: &Lasting) {
        let tangent = shearing.respond(&clay(), at, before).tangent;
        let h = 1e-7;
        for column in 0..3 {
            let nudged = |by: f64| {
                let mut e = <[f64; 3]>::from(at);
                e[column] += by;
                <[f64; 3]>::from(shearing.respond(&clay(), strain(e), before).stress)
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
