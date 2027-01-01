//! What holds single nodes of a [`Motion`](crate::Motion) from outside.

use crate::{FeaError, Vec2, length};

/// Pulls a node towards a place that does not move, and slows it down. The same in all directions, unless it
/// slides.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hold {
    pub node: usize,
    /// Where it pulls the node to. Not a displacement.
    pub to: Vec2,
    /// N/m.
    pub stiffness: f64,
    /// Newtons for each m/s.
    pub damping: f64,
    pub slide: Option<Slide>,
}

/// Makes a [`Hold`] act in one direction only, with the node free to slide across that.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Slide {
    /// The direction it still holds in, of length 1.
    pub normal: Vec2,
    /// A steady force on the node, such as from friction, in newtons.
    pub drag: Vec2,
}

impl Hold {
    pub(crate) fn validate(&self, nodes: usize) -> Result<(), FeaError> {
        if self.node >= nodes {
            return Err(FeaError::MissingReference);
        }
        let usable = |v: f64| v.is_finite() && v >= 0.0;
        let can_slide = self.slide.is_none_or(|Slide { normal, drag }| {
            (length(normal) - 1.0).abs() < 1e-6 && drag.iter().all(|v| v.is_finite())
        });
        if can_slide
            && self.to.iter().all(|v| v.is_finite())
            && usable(self.stiffness)
            && usable(self.damping)
        {
            Ok(())
        } else {
            Err(FeaError::InvalidNumber)
        }
    }

    /// Newtons on a node that is there and moves like that.
    pub fn force(&self, position: Vec2, velocity: Vec2) -> Vec2 {
        let force = [0, 1]
            .map(|c| self.stiffness * (self.to[c] - position[c]) - self.damping * velocity[c]);
        match self.slide {
            None => force,
            Some(Slide { normal, drag }) => {
                let share = force[0] * normal[0] + force[1] * normal[1];
                [0, 1].map(|c| share * normal[c] + drag[c])
            }
        }
    }

    /// The directions it resists, and how much the force falls for each metre along them, if speed grows
    /// by `rate` for each metre.
    pub(crate) fn resistance(&self, rate: f64) -> impl Iterator<Item = (f64, Vec2)> + use<> {
        let resistance = self.stiffness + self.damping * rate;
        let directions = match self.slide {
            None => [Some([1.0, 0.0]), Some([0.0, 1.0])],
            Some(Slide { normal, .. }) => [Some(normal), None],
        };
        (directions.into_iter().flatten()).map(move |direction| (resistance, direction))
    }
}
