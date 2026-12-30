//! Materials that give way before they break: past a limit they stretch for little more stress,
//! and stay stretched. Loads then move to parts that can still take them.
//!
//! Von Mises plasticity in plane stress, with a stress limit that rises in proportion to the
//! stretch. Each point is returned to the limit in one go, after Simo and Taylor, "A return
//! mapping algorithm for plane stress elastoplasticity", 1986.

use crate::{FeaError, IsotropicElastic, Strain, Stress};

/// How a material gives way.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Yielding {
    /// The von Mises stress at which it begins, in pascals.
    pub stress: f64,
    /// How much more stress it takes for each unit of lasting strain, in pascals. A little of it
    /// spreads the stretching over a length of the part, instead of all at one place.
    pub hardening: f64,
    /// The lasting strain at which it breaks, such as 0.1 for 10%.
    pub stretch: f64,
}

/// What yielding has left at a point.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Lasting {
    /// Strain that stays when the load is gone.
    pub strain: Strain,
    /// All the yielding that has ever happened there, in any direction. Never falls.
    pub amount: f64,
}

pub(crate) const UNYIELDED: Lasting = Lasting {
    strain: Strain {
        xx: 0.0,
        yy: 0.0,
        gamma_xy: 0.0,
    },
    amount: 0.0,
};

/// How stress changes with strain, both in the order xx, yy, xy.
pub(crate) type Tangent = [[f64; 3]; 3];

pub(crate) struct Response {
    pub stress: Stress,
    pub tangent: Tangent,
    pub lasting: Lasting,
}

impl Yielding {
    pub(crate) fn validate(&self) -> Result<(), FeaError> {
        let usable = |v: f64| v.is_finite() && v > 0.0;
        // Without any hardening, a part at its limit has no single answer.
        if usable(self.stress) && usable(self.hardening) && self.stretch > 0.0 {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }

    /// The stress at a strain, for a point that has yielded as `before` says.
    pub(crate) fn respond(
        &self,
        material: &IsotropicElastic,
        strain: Strain,
        before: &Lasting,
    ) -> Response {
        let trial = material.stress(Strain {
            xx: strain.xx - before.strain.xx,
            yy: strain.yy - before.strain.yy,
            gamma_xy: strain.gamma_xy - before.strain.gamma_xy,
        });
        let elastic = elastic_tangent(material);
        let limit = self.stress + self.hardening * before.amount;
        // A point left exactly on its limit springs back like any other. Rounding must not decide.
        if trial.von_mises() <= limit * (1.0 + 1e-9) {
            return Response {
                stress: trial,
                tangent: elastic,
                lasting: *before,
            };
        }
        // Three independent parts of the stress shrink by simple factors as `flow` grows: the
        // even pull in both directions, the difference between them, and the shear.
        let even = trial.xx + trial.yy;
        let uneven = trial.yy - trial.xx;
        let even_rate = (elastic[0][0] + elastic[0][1]) / 3.0;
        let uneven_rate = 2.0 * elastic[2][2];
        let from_even = even * even / 4.0;
        let from_uneven = 0.75 * uneven * uneven + 3.0 * trial.xy * trial.xy;
        // The von Mises stress left after some flow, and how fast it falls.
        let left = |flow: f64| {
            let (a, b) = (1.0 + even_rate * flow, 1.0 + uneven_rate * flow);
            let stress = (from_even / (a * a) + from_uneven / (b * b)).sqrt();
            let slope = -(from_even * even_rate / (a * a * a)
                + from_uneven * uneven_rate / (b * b * b))
                / stress;
            (stress, slope)
        };
        // The excess falls steadily with a slope that eases off, so Newton's method from zero
        // approaches from one side and cannot overshoot.
        let mut flow = 0.0;
        for _ in 0..50 {
            let (stress, slope) = left(flow);
            let excess = stress * (1.0 - self.hardening * 2.0 / 3.0 * flow) - limit;
            let fall = slope * (1.0 - self.hardening * 2.0 / 3.0 * flow)
                - stress * self.hardening * 2.0 / 3.0;
            flow -= excess / fall;
            if excess.abs() <= 1e-12 * limit {
                break;
            }
        }
        let (a, b) = (1.0 + even_rate * flow, 1.0 + uneven_rate * flow);
        let (even, uneven) = (even / a, uneven / b);
        let stress = Stress {
            xx: (even - uneven) / 2.0,
            yy: (even + uneven) / 2.0,
            xy: trial.xy / b,
        };
        // The direction in which the point stretches.
        let push = [
            (2.0 * stress.xx - stress.yy) / 3.0,
            (2.0 * stress.yy - stress.xx) / 3.0,
            2.0 * stress.xy,
        ];
        let von_mises = stress.von_mises();
        let lasting = Lasting {
            strain: Strain {
                xx: before.strain.xx + flow * push[0],
                yy: before.strain.yy + flow * push[1],
                gamma_xy: before.strain.gamma_xy + flow * push[2],
            },
            amount: before.amount + flow * 2.0 / 3.0 * von_mises,
        };

        // Stiffness at a fixed flow, less what the change in flow gives back.
        let even_part = (elastic[0][0] + elastic[0][1]) / 2.0 / a;
        let uneven_part = elastic[2][2] / b;
        let mut tangent = [
            [even_part + uneven_part, even_part - uneven_part, 0.0],
            [even_part - uneven_part, even_part + uneven_part, 0.0],
            [0.0, 0.0, uneven_part],
        ];
        let along = tangent.map(|row| row.iter().zip(push).map(|(t, p)| t * p).sum::<f64>());
        let squared = 2.0 / 3.0 * von_mises * von_mises;
        let resistance =
            2.0 / 3.0 * self.hardening * squared / (1.0 - 2.0 / 3.0 * self.hardening * flow);
        let total = along.iter().zip(push).map(|(a, p)| a * p).sum::<f64>() + resistance;
        for (row, a) in tangent.iter_mut().zip(along) {
            for (t, b) in row.iter_mut().zip(along) {
                *t -= a * b / total;
            }
        }
        Response {
            stress,
            tangent,
            lasting,
        }
    }
}

pub(crate) fn elastic_tangent(material: &IsotropicElastic) -> Tangent {
    let unit = |xx, yy, gamma_xy| {
        let s = material.stress(Strain { xx, yy, gamma_xy });
        [s.xx, s.yy, s.xy]
    };
    // Symmetric, so columns are rows.
    [
        unit(1.0, 0.0, 0.0),
        unit(0.0, 1.0, 0.0),
        unit(0.0, 0.0, 1.0),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    const YIELDING: Yielding = Yielding {
        stress: 250e6,
        hardening: 2e9,
        stretch: 0.1,
    };

    fn steel() -> IsotropicElastic {
        IsotropicElastic::new(200e9, 0.3).unwrap()
    }

    fn strain([xx, yy, gamma_xy]: [f64; 3]) -> Strain {
        Strain { xx, yy, gamma_xy }
    }

    #[test]
    fn stress_stays_on_the_rising_limit() {
        for e in [
            [0.002, 0.0, 0.0],
            [0.01, 0.01, 0.0],
            [0.0, 0.0, 0.02],
            [0.05, -0.02, 0.01],
            [-0.003, 0.001, -0.004],
        ] {
            let r = YIELDING.respond(&steel(), strain(e), &UNYIELDED);
            let limit = YIELDING.stress + YIELDING.hardening * r.lasting.amount;
            assert!((r.stress.von_mises() / limit - 1.0).abs() < 1e-9, "{e:?}");
            assert!(r.lasting.amount > 0.0);
            // What is not lasting is elastic.
            let kept = steel().stress(strain([
                e[0] - r.lasting.strain.xx,
                e[1] - r.lasting.strain.yy,
                e[2] - r.lasting.strain.gamma_xy,
            ]));
            assert!((kept.xx - r.stress.xx).abs() < 1.0);
            assert!((kept.yy - r.stress.yy).abs() < 1.0);
            assert!((kept.xy - r.stress.xy).abs() < 1.0);
        }
    }

    #[test]
    fn unloading_is_elastic_and_leaves_a_stretch() {
        let there = YIELDING.respond(&steel(), strain([0.01, -0.005, 0.0]), &UNYIELDED);
        let back = YIELDING.respond(&steel(), there.lasting.strain, &there.lasting);
        assert_eq!(back.lasting, there.lasting);
        assert!(back.stress.von_mises() < 1.0);
        assert!(there.lasting.strain.xx > 0.008);
    }

    #[test]
    fn tangent_is_the_slope_of_stress() {
        let before = YIELDING
            .respond(&steel(), strain([0.004, -0.002, 0.003]), &UNYIELDED)
            .lasting;
        for at in [[0.001, 0.0, 0.0], [0.01, 0.002, -0.004], [-0.02, 0.0, 0.03]] {
            let tangent = YIELDING.respond(&steel(), strain(at), &before).tangent;
            let h = 1e-8;
            for column in 0..3 {
                let nudged = |by: f64| {
                    let mut e = at;
                    e[column] += by;
                    let s = YIELDING.respond(&steel(), strain(e), &before).stress;
                    [s.xx, s.yy, s.xy]
                };
                let (low, high) = (nudged(-h), nudged(h));
                for row in 0..3 {
                    let slope = (high[row] - low[row]) / (2.0 * h);
                    let error = (tangent[row][column] - slope).abs();
                    assert!(error < 1e-5 * 200e9, "{at:?} {row} {column}: {error}");
                }
            }
        }
    }
}
