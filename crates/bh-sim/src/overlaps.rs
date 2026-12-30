//! Tells which parts are solid to each other where they overlap, and which pass each other.

use std::collections::BTreeMap;
use std::ops::Range;

use bh_fea::Vec2;
use bh_model::{Joint, JointType, Outline, Point};

/// By default nothing passes anything.
#[derive(Debug, Clone, Default)]
pub(crate) struct Overlaps {
    /// The elements of each part, in order.
    parts: Vec<Range<usize>>,
    /// For two parts that pass each other somewhere, the lower first: every place where they
    /// overlap, and whether they pass each other there.
    places: BTreeMap<(usize, usize), Vec<(Outline, bool)>>,
}

impl Overlaps {
    /// `index` gives the place of a joint's parts among `parts`.
    pub fn new(
        parts: Vec<Range<usize>>,
        joints: &[Joint],
        index: impl Fn(&Joint) -> [usize; 2],
    ) -> Self {
        let mut places: BTreeMap<_, Vec<_>> = BTreeMap::new();
        for joint in joints {
            let [a, b] = index(joint);
            let passes = joint.joint == JointType::Separate;
            (places.entry((a.min(b), a.max(b))).or_default()).push((joint.region.clone(), passes));
        }
        places.retain(|_, places| places.iter().any(|(_, passes)| *passes));
        Self { parts, places }
    }

    fn part(&self, element: usize) -> usize {
        self.parts.partition_point(|part| part.end <= element)
    }

    /// Whether two elements belong to parts that ignore each other near a place on the structure as
    /// built. Parts that only touch do not.
    pub fn passes(&self, a: usize, b: usize, near: Vec2) -> bool {
        self.parts_pass(self.part(a), self.part(b), near)
    }

    fn parts_pass(&self, a: usize, b: usize, [x, y]: Vec2) -> bool {
        let Some(places) = self.places.get(&(a.min(b), a.max(b))) else {
            return false;
        };
        let distance = |region: &Outline| region.distance_to(Point { x, y });
        (places.iter())
            .min_by(|(i, _), (j, _)| distance(i).total_cmp(&distance(j)))
            .is_some_and(|(_, passes)| *passes)
    }

    /// Starts above everything, to go straight down through the structure.
    pub fn descend(&self) -> Descent<'_> {
        Descent {
            overlaps: self,
            inside: BTreeMap::new(),
        }
    }
}

/// Keeps count of what is around a point that moves down.
pub(crate) struct Descent<'a> {
    overlaps: &'a Overlaps,
    /// How many times it has gone into each part without coming out.
    inside: BTreeMap<usize, i32>,
}

impl Descent<'_> {
    /// Goes in through the top of an element, at a place on the structure as built. Tells whether
    /// that top is covered: inside something that does not pass it.
    pub fn enter(&mut self, element: usize, at: Vec2) -> bool {
        let part = self.overlaps.part(element);
        let covered = (self.inside.iter())
            .any(|(&other, &count)| count > 0 && !self.overlaps.parts_pass(part, other, at));
        *self.inside.entry(part).or_default() += 1;
        covered
    }

    /// Comes out through the underside of an element.
    pub fn leave(&mut self, element: usize) {
        *(self.inside.entry(self.overlaps.part(element))).or_default() -= 1;
    }
}

#[cfg(test)]
mod tests {
    use bh_model::PartId;

    use super::*;

    /// Three parts of ten elements. The first two overlap at x from 0 to 1 and from 8 to 9.
    fn overlaps(left: JointType, right: JointType) -> Overlaps {
        let joint = |x: f64, joint| Joint {
            kept: PartId::Member(0),
            edge: vec![],
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x, y: 0.0 },
            joint,
            pin: Point { x, y: 0.0 },
            region: Outline {
                boundary: [(x, 0.0), (x + 1.0, 0.0), (x + 1.0, 1.0), (x, 1.0)]
                    .map(|(x, y)| Point { x, y })
                    .to_vec(),
                holes: vec![],
            },
            choices: vec![joint],
        };
        let joints = [joint(0.0, left), joint(8.0, right)];
        Overlaps::new(vec![0..10, 10..20, 20..30], &joints, |_| [1, 0])
    }

    #[test]
    fn two_parts_can_pass_at_one_place_and_be_solid_at_another() {
        let overlaps = overlaps(JointType::Separate, JointType::Bolted);
        for (a, b) in [(9, 10), (10, 9)] {
            assert!(overlaps.passes(a, b, [0.5, 0.5]));
            assert!(overlaps.passes(a, b, [3.0, 0.5]));
            assert!(!overlaps.passes(a, b, [8.5, 0.5]));
        }
        // Itself, and a part it has no joint with.
        assert!(!overlaps.passes(0, 9, [0.5, 0.5]));
        assert!(!overlaps.passes(0, 20, [0.5, 0.5]));
    }

    #[test]
    fn a_top_is_covered_by_anything_around_it_that_does_not_pass_it() {
        let overlaps = overlaps(JointType::Separate, JointType::Merged);
        let mut descent = overlaps.descend();
        assert!(!descent.enter(0, [0.5, 0.9]));
        assert!(!descent.enter(10, [0.5, 0.5]));
        assert!(descent.enter(20, [0.5, 0.4]));
        descent.leave(0);
        descent.leave(20);
        // Now only inside the second part.
        assert!(!descent.enter(0, [0.5, 0.2]));
        assert!(descent.enter(11, [0.5, 0.1]));
        let mut descent = overlaps.descend();
        assert!(!descent.enter(0, [8.5, 0.9]));
        assert!(descent.enter(10, [8.5, 0.5]));
    }
}
