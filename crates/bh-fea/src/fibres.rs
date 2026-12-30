//! Parts that only pull, such as cables: strong fibres along the part, in a body that is too soft to
//! matter.
//!
//! The fibres of an element share one stress, set by how much it has stretched along them on average.
//! With one element across a cable, it hardly resists being bent.
//!
//! In a [`crate::Motion`], fibres that are pushed go slack, and pull again as soon as they are
//! stretched. A
//! [`crate::Solver`] finds the cables that are slack by itself.

use crate::{IsotropicElastic, Strain, Stress, Vec2};

/// Stiffness of the body, in every way, as a share of that of the fibres. Enough to spread the
/// pull at a joint over the depth.
const BODY: f64 = 0.005;
/// The strain at which fibres that are pushed go slack. For steel rope the push there is less than
/// what one metre of it weighs.
const GOES_SLACK: f64 = 3e-7;
/// What is left of the stiffness along slack fibres, as a share.
const SLACK: f64 = 1e-5;
/// The most that slack fibres shorten before the body resists, as a strain. Without this, an element
/// of a thick cable that is pushed would end up inside out.
const MOST_SHORTENED: f64 = 0.25;
/// Friction in the fibres, as a share of what it is in a solid of their stiffness.
const RUBS: f64 = 0.02;

/// The fibres of one element.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Fibres {
    /// A unit vector.
    pub along: Vec2,
    youngs_modulus: f64,
}

impl Fibres {
    /// `along` may have any length but zero.
    pub fn new(along: Vec2, youngs_modulus: f64) -> Self {
        let length = along[0].hypot(along[1]);
        Self {
            along: along.map(|c| c / length),
            youngs_modulus,
        }
    }

    /// The body that the fibres are in. It does not get thinner when it is pulled, so that along the
    /// fibres it adds just its own stiffness.
    pub fn body(&self) -> IsotropicElastic {
        IsotropicElastic::new(BODY * self.youngs_modulus, 0.0).expect("the fibres are stiff")
    }

    /// How much longer a strain makes the fibres, as a share.
    pub fn stretch(&self, strain: Strain) -> f64 {
        let [x, y] = self.along;
        strain.xx * x * x + strain.yy * y * y + strain.gamma_xy * x * y
    }

    /// A pull along the fibres as a stress in the axes of the whole.
    pub fn stress(&self, pull: f64) -> Stress {
        let [x, y] = self.along;
        Stress {
            xx: pull * x * x,
            yy: pull * y * y,
            xy: pull * x * y,
        }
    }

    /// The stiffness that taut fibres add to that of the body.
    pub fn taut(&self) -> f64 {
        (1.0 - BODY) * self.youngs_modulus
    }

    /// The stiffness that friction in the fibres goes by. It is the same in slack ones: friction that
    /// went by their stress would come and go with it, and a short step could not find its balance.
    pub fn rubbing(&self) -> f64 {
        RUBS * self.youngs_modulus
    }

    /// The stress in the fibres on top of that of the body, and how it changes with their strain.
    /// Together, the two never lose stress as the strain grows.
    pub fn respond(&self, strain: f64) -> (f64, f64) {
        let past = strain + GOES_SLACK;
        if past > 0.0 {
            return (self.taut() * strain, self.taut());
        }
        let slack = (SLACK - BODY) * self.youngs_modulus;
        let stress = slack * past.max(-MOST_SHORTENED) - self.taut() * GOES_SLACK;
        (stress, if past > -MOST_SHORTENED { slack } else { 0.0 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_push_is_hardly_resisted_and_a_pull_fully() {
        let e = 200e9;
        let fibres = Fibres::new([3.0, 4.0], e);
        assert_eq!(fibres.along, [0.6, 0.8]);
        let whole = |strain: f64| fibres.respond(strain).0 + BODY * e * strain;
        assert!((whole(1e-3) / (e * 1e-3) - 1.0).abs() < 1e-12);
        // 0.06 MPa where a solid would push with 200.
        assert!(whole(-1e-3) < 0.0 && whole(-1e-3) > -e * 4e-7);
        let mut last = f64::NEG_INFINITY;
        for i in -2000..100 {
            let stress = whole(f64::from(i) * 1e-4);
            assert!(stress > last, "{i}");
            last = stress;
        }
    }

    #[test]
    fn stiffness_is_the_slope_of_stress() {
        let fibres = Fibres::new([1.0, 0.0], 200e9);
        for strain in [1e-3, -1e-7, -1e-3, -0.4] {
            let h = 1e-8;
            let slope = (fibres.respond(strain + h).0 - fibres.respond(strain - h).0) / (2.0 * h);
            assert!(
                (fibres.respond(strain).1 - slope).abs() < 1e-5 * 200e9,
                "{strain}"
            );
        }
    }
}
