use crate::Material;

/// What holds the parts of a joint together until it is pulled too hard. The two are for each
/// square metre of edge that is glued, or each cubic metre of overlap that is bolted.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bond {
    /// N
    pub strength: f64,
    /// N/m
    pub stiffness: f64,
}

impl Bond {
    /// PLACEHOLDER: a common structural glue, in a layer 2 mm thick. The same for every material.
    pub(crate) const GLUE: Self = Self {
        strength: 10e6,
        stiffness: 0.5e12,
    };

    /// Soil clings to what is in it for as long as it does not slide itself.
    ///
    /// PLACEHOLDER: with all of its strength, also when it is pulled, over 5 mm. Smooth steel would get
    /// less.
    pub(crate) fn glue(a: &Material, b: &Material) -> Self {
        const SHIFT: f64 = 5e-3;
        let weaker = [a, b].into_iter().filter_map(|m| m.slides_at);
        weaker.reduce(f64::min).map_or(Self::GLUE, |strength| Self {
            strength,
            stiffness: strength / SHIFT,
        })
    }

    /// PLACEHOLDER: each metre along the overlap of two bolted beams holds this many times what the weaker
    /// one can take when it is pushed.
    pub(crate) const BOLTS_PER_METRE: f64 = 2.0;

    /// Bolts bear on the material around them, so the softer one decides how much they hold.
    ///
    /// PLACEHOLDER: the two shift by 1 mm before the bolts fail.
    pub(crate) fn bolts(a: &Material, b: &Material) -> Self {
        const SHIFT: f64 = 1e-3;
        let strength = Self::BOLTS_PER_METRE * a.compressive_strength.min(b.compressive_strength);
        Self {
            strength,
            stiffness: strength / SHIFT,
        }
    }

    /// Bolts that are cast into the ground, for each square metre of the seat that a member has in it.
    /// The ground bears whatever presses on the seat, so they only keep the member from lifting off
    /// and from sliding along it.
    ///
    /// PLACEHOLDER: one bolt as thick as a thumb for each 0.15 m², which the ground lets go of before it
    /// snaps. The same for every material. Few enough that a thin plate tears out of its banks before
    /// it can carry a heavy truck by hanging between them like a strap.
    pub(crate) const ANCHOR_BOLTS: Self = Self {
        strength: 2e6,
        stiffness: 5e9,
    };

    /// How far it gives before it fails, in metres.
    pub fn limit(&self) -> f64 {
        self.strength / self.stiffness
    }
}
