//! Ramps that the game adds to small steps in the road, so that vehicles do not bump into them.

use bh_fea::Vec2;

use crate::road::FACE;
use crate::surface::{CLIMB, LOOK, Side};

/// Rise for each metre.
/// PLACEHOLDER: steep for a real road, but short enough for the ground in front of a bridge.
const SLOPE: f64 = 0.25;
/// How many places it takes to get that steep at the foot of a ramp, and level again at its top. Sharp
/// bends there would jolt a vehicle much like the step. It is an even number.
const ROUNDED: usize = 20;
/// The least step that gets a ramp, in metres. Wheels do not notice less.
const LEAST: f64 = 0.03;
/// The highest one. Vehicles stop in front of anything higher.
/// PLACEHOLDER: v said "small steps", and not how small.
const MOST: f64 = CLIMB;
/// The longest ramp, in places that the road is looked at.
const LONGEST: usize = (MOST / SLOPE / LOOK) as usize + ROUNDED;

/// What the road is on.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum On {
    /// Road that is not part of the structure or its site, and never moves.
    Fixed,
    Side(Side),
    /// Nothing. Wheels roll over it.
    Gap,
}

/// The road at one place.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Place {
    pub on: On,
    pub height: f64,
}

/// How high ramps are along the road. They lie on what is lower at a step, move with it, and weigh
/// nothing.
#[derive(Debug, Clone, Default)]
pub(crate) struct Ramps {
    /// Where the first place is.
    start: f64,
    places: Vec<Place>,
    /// Metres of ramp on each place.
    rises: Vec<f64>,
    /// Whether there is a step between each place and the next.
    steps: Vec<bool>,
}

/// A piece of ramp as built, on something straight.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RampPiece {
    /// Its left and right end, on what it lies on.
    pub foot: [[f64; 2]; 2],
    /// How high it is at both, in metres.
    pub rise: [f64; 2],
}

impl Ramps {
    /// For road that starts at `start` with a place every [`LOOK`] metres.
    pub fn new(start: f64, road: &[Place]) -> Self {
        // The fixed road goes on at both ends.
        let more = |end: Option<&Place>| match end {
            Some(place) if place.on == On::Fixed => vec![*place; LONGEST],
            _ => vec![],
        };
        let before = more(road.first());
        let start = start - before.len() as f64 * LOOK;
        let places = [&before[..], road, &more(road.last())].concat();
        let jumps = jumps(&places);
        // How high the road is if only steps count, and not its slopes.
        let mut stairs = vec![0.0; places.len()];
        for (i, jump) in jumps.iter().enumerate() {
            stairs[i + 1] = stairs[i] + jump;
        }
        // As high as what is near, so that a ramp is level when it reaches the top.
        let around = |i: usize| {
            &stairs[i.saturating_sub(ROUNDED / 2)..stairs.len().min(i + ROUNDED / 2 + 1)]
        };
        let mut tops: Vec<f64> = (0..stairs.len())
            .map(|i| around(i).iter().copied().fold(f64::NEG_INFINITY, f64::max))
            .collect();
        for i in 1..tops.len() {
            tops[i] = tops[i].max(tops[i - 1] - SLOPE * LOOK);
        }
        for i in (1..tops.len()).rev() {
            tops[i - 1] = tops[i - 1].max(tops[i] - SLOPE * LOOK);
        }
        let mut rounded = tops.clone();
        for (around, middle) in tops.windows(ROUNDED + 1).zip(&mut rounded[ROUNDED / 2..]) {
            *middle = around.iter().sum::<f64>() / around.len() as f64;
        }
        // Up to rounding.
        let rise = |(top, stair): (&f64, &f64)| Some(top - stair).filter(|&r| r > 1e-6);
        Self {
            start,
            rises: (rounded.iter().zip(&stairs))
                .map(|at| rise(at).unwrap_or(0.0))
                .collect(),
            steps: jumps.iter().map(|&jump| jump != 0.0).collect(),
            places,
        }
    }

    /// How high the ramp is at a place on a part of the road as built, and its rise per metre.
    pub fn on(&self, on: On, [x, y]: Vec2) -> [f64; 2] {
        let along = (x - self.start) / LOOK;
        if along < 0.0 || along >= self.steps.len() as f64 {
            return [0.0; 2];
        }
        let i = along as usize;
        let rises = [self.rises[i], self.rises[i + 1]];
        if rises == [0.0; 2] {
            return rises;
        }
        let on_it = [i, i + 1].map(|i| self.places[i].on == on);
        if self.steps[i] && on_it == [false; 2] {
            // The step can take a few places if it leans, and what lies on either side of it can go
            // on for a bit as another element.
            let before = self.steps[..i]
                .iter()
                .rev()
                .take_while(|&&step| step)
                .count();
            let after = self.steps[i..].iter().take_while(|&&step| step).count();
            let far = |i: usize| (self.places[i].height - y).abs();
            let (a, b) = (i - before, i + after);
            let nearest = if far(a) < far(b) { a } else { b };
            let is_near = far(nearest) < FACE * LOOK;
            return [if is_near { self.rises[nearest] } else { 0.0 }, 0.0];
        }
        match (on_it[0], on_it[1]) {
            (false, false) => [0.0; 2],
            // It ends here.
            (true, false) if self.steps[i] => [rises[0], 0.0],
            (false, true) if self.steps[i] => [rises[1], 0.0],
            _ => {
                let rise = rises[1] - rises[0];
                [rises[0] + rise * along.fract(), rise / LOOK]
            }
        }
    }

    /// The height of the road with its ramps every [`LOOK`] metres, and where that begins. It has
    /// all of the ramps that go on over fixed road.
    pub fn heights(&self) -> (f64, Vec<f64>) {
        let heights =
            (self.places.iter().zip(&self.rises)).map(|(place, rise)| place.height + rise);
        (self.start, heights.collect())
    }

    /// All ramps in short pieces, to draw them where they move with what they lie on. Each goes on to where the higher side of its step begins.
    pub fn pieces(&self) -> Vec<RampPiece> {
        let mut pieces = Vec::new();
        for i in 0..self.steps.len() {
            let [a, b] = [i, i + 1].map(|i| self.places[i]);
            let mut rise = [self.rises[i], self.rises[i + 1]];
            let mut heights = [a.height, b.height];
            if self.steps[i] {
                let lower = usize::from(rise[1] > rise[0]);
                (rise, heights) = ([rise[lower]; 2], [heights[lower]; 2]);
            }
            if rise == [0.0; 2] || a.on == On::Gap || b.on == On::Gap {
                continue;
            }
            let x = |i: usize| self.start + i as f64 * LOOK;
            pieces.push(RampPiece {
                foot: [[x(i), heights[0]], [x(i + 1), heights[1]]],
                rise,
            });
        }
        pieces
    }
}

/// How far the road jumps up or down between each place and the next, where that is a step that gets
/// a ramp, and otherwise zero.
fn jumps(places: &[Place]) -> Vec<f64> {
    let mut jumps = vec![0.0; places.len().saturating_sub(1)];
    let is_steep = |change: f64| change.abs() > FACE * LOOK;
    let mut at = 0;
    // The change over the last place.
    let mut before = 0.0;
    while at + 1 < places.len() {
        let is_road = |place: &Place| place.on != On::Gap;
        let Some(wide) = places[at + 1..].iter().position(is_road).map(|i| i + 1) else {
            break;
        };
        let to = at + wide;
        let change = places[to].height - places[at].height;
        let after = match places.get(to + 1) {
            Some(next) if next.on != On::Gap => next.height - places[to].height,
            _ => 0.0,
        };
        // A slope that goes on is no step, also over a gap.
        let [a, b] = [before, after]
            .map(|slope| if is_steep(slope) { 0.0 } else { slope })
            .map(|slope| slope * wide as f64);
        let jump = change - change.clamp(a.min(b), a.max(b));
        if jump.abs() > LEAST {
            // Next to the lower side, because the ramp lies there.
            jumps[if jump > 0.0 { at } else { to - 1 }] = jump;
        }
        before = change / wide as f64;
        at = to;
    }
    // The end of a member can lean, and then it takes more than one place to get up.
    let mut start = 0;
    while start < jumps.len() {
        let same = |jump: &&f64| **jump * jumps[start] > 0.0;
        let length = jumps[start..].iter().take_while(same).count().max(1);
        let run = &mut jumps[start..start + length];
        if run.iter().sum::<f64>().abs() > MOST {
            run.fill(0.0);
        }
        start += length;
    }
    jumps
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOWER: On = On::Side(Side {
        element: 0,
        number: 2,
    });
    const UPPER: On = On::Side(Side {
        element: 1,
        number: 2,
    });

    /// Road from x = 0 with fixed road at both ends, and `road` for each place between them.
    fn along(metres: f64, road: impl Fn(f64) -> (On, f64)) -> Ramps {
        let count = (metres / LOOK).round() as usize;
        let places: Vec<Place> = (0..=count)
            .map(|i| {
                let (mut on, height) = road(i as f64 * LOOK);
                if i == 0 || i == count {
                    on = On::Fixed;
                }
                Place { on, height }
            })
            .collect();
        Ramps::new(0.0, &places)
    }

    fn assert_smooth(ramps: &Ramps, steepest: f64) {
        for pair in ramps.heights().1.windows(2) {
            let slope = (pair[1] - pair[0]).abs() / LOOK;
            assert!(slope < steepest + 1e-6, "{slope}");
        }
    }

    #[test]
    fn a_ramp_leads_up_to_a_step_and_down_from_it() {
        let ramps = along(20.0, |x| match x {
            5.01..15.01 => (UPPER, 0.5),
            _ => (LOWER, 0.0),
        });
        assert_smooth(&ramps, SLOPE);
        let near = |[rise, slope]: [f64; 2], expected: [f64; 2]| {
            assert!((rise - expected[0]).abs() < 0.02, "{rise}");
            assert!((slope - expected[1]).abs() < 1e-6, "{slope}");
        };
        // It takes 2 m to rise by half a metre, and 1 m more to bend.
        near(ramps.on(LOWER, [1.9, 0.0]), [0.0, 0.0]);
        near(ramps.on(LOWER, [3.5, 0.0]), [0.25, SLOPE]);
        near(ramps.on(LOWER, [5.02, 0.0]), [0.5, 0.0]);
        near(ramps.on(LOWER, [16.5, 0.0]), [0.25, -SLOPE]);
        // It does not lie on the deck, nor on the ground below that.
        for x in [5.02, 6.0, 14.9] {
            near(ramps.on(UPPER, [x, 0.5]), [0.0, 0.0]);
        }
        near(ramps.on(LOWER, [5.2, 0.0]), [0.0, 0.0]);
        let pieces = ramps.pieces();
        let up = pieces.iter().take_while(|piece| piece.foot[0][0] < 10.0);
        let (first, last) = (pieces[0], up.last().unwrap());
        assert!((first.foot[0][0] - 2.0).abs() < 0.11 && first.rise[0] < 0.01);
        // Up to where the deck begins.
        assert!((last.foot[1][0] - 5.05).abs() < 1e-6 && (last.rise[1] - 0.5).abs() < 0.01);
    }

    #[test]
    fn a_ramp_goes_on_over_the_fixed_road() {
        let ramps = along(20.0, |x| if x > 0.5 { (UPPER, 1.0) } else { (LOWER, 0.0) });
        assert!((ramps.on(On::Fixed, [-2.0, 0.0])[0] - 0.5).abs() < 0.03);
        assert_eq!(ramps.on(On::Fixed, [-5.0, 0.0])[0], 0.0);
        assert_eq!(ramps.on(On::Fixed, [-100.0, 0.0])[0], 0.0);
        // There is no step at the far end, where the fixed road is as high.
        assert_eq!(ramps.on(On::Fixed, [21.0, 0.0])[0], 0.0);
    }

    #[test]
    fn stairs_and_grooves_become_one_slope() {
        let ramps = along(20.0, |x| match x {
            8.01..9.01 => (UPPER, 0.4),
            9.01..12.01 => (LOWER, 0.8),
            12.01..13.01 => (UPPER, 0.3),
            13.01.. => (LOWER, 0.8),
            _ => (LOWER, 0.0),
        });
        assert_smooth(&ramps, SLOPE);
    }

    #[test]
    fn slopes_and_steps_that_are_too_high_get_none() {
        // Up at 45° and down again, with a crack in the way up and at the top.
        let ramps = along(20.0, |x| {
            let height = (10.0 - (x - 10.0).abs()).max(0.0);
            match x {
                4.01..4.51 | 9.81..10.21 => (On::Gap, height),
                _ => (LOWER, height),
            }
        });
        assert_eq!(ramps.pieces(), []);
        // An end that leans takes more than one place to rise by 1.5 m.
        let ramps = along(20.0, |x| (LOWER, ((x - 10.0) * 5.0).clamp(0.0, 1.5)));
        assert_eq!(ramps.pieces(), []);
        let ramps = along(20.0, |x| (LOWER, ((x - 10.0) * 5.0).clamp(0.0, 1.0)));
        assert_smooth(&ramps, SLOPE);
    }

    #[test]
    fn a_ramp_ends_at_the_crack_in_front_of_a_step() {
        let ramps = along(20.0, |x| match x {
            8.01..8.41 => (On::Gap, 0.0),
            8.41.. => (UPPER, 0.5),
            _ => (LOWER, 0.0),
        });
        assert!((ramps.on(LOWER, [8.02, 0.0])[0] - 0.5).abs() < 0.02);
        assert!((ramps.on(LOWER, [6.5, 0.0])[0] - 0.25).abs() < 0.02);
        assert_eq!(ramps.on(UPPER, [9.0, 0.5])[0], 0.0);
    }

    #[test]
    fn nothing_below_the_road_gets_a_ramp() {
        // The lower part goes on below the first stair, on which the ramp to the second one lies.
        let ramps = along(20.0, |x| match x {
            8.01..10.01 => (UPPER, 0.5),
            10.01.. => (UPPER, 1.0),
            _ => (LOWER, 0.0),
        });
        assert!(ramps.on(UPPER, [9.0, 0.5])[0] > 0.1);
        assert_eq!(ramps.on(LOWER, [9.0, 0.0]), [0.0; 2]);
        // It can start another element just before the step.
        let next = On::Side(Side {
            element: 7,
            number: 2,
        });
        assert!((ramps.on(next, [8.03, 0.0])[0] - ramps.on(LOWER, [8.0, 0.0])[0]).abs() < 0.02);
        assert_eq!(ramps.on(next, [9.0, 0.0]), [0.0; 2]);
    }

    #[test]
    fn a_ramp_reaches_up_to_an_end_that_leans() {
        // The end takes two places, of which the middle one is on the end itself.
        let end = On::Side(Side {
            element: 5,
            number: 1,
        });
        let ramps = along(20.0, |x| match x {
            ..9.99 => (UPPER, 1.0),
            9.99..10.01 => (end, 0.6),
            _ => (LOWER, 0.0),
        });
        for x in [9.96, 9.99, 10.01, 10.04] {
            let [rise, _] = ramps.on(LOWER, [x, 0.0]);
            assert!((rise - 1.0).abs() < 0.02, "{rise} at {x}");
            let [rise, _] = ramps.on(UPPER, [x, 1.0]);
            assert!(rise < 0.01, "{rise} at {x}");
        }
    }

    #[test]
    fn no_piece_is_drawn_over_a_gap() {
        let ramps = along(20.0, |x| match x {
            7.01..7.41 => (On::Gap, 0.0),
            8.01.. => (UPPER, 0.5),
            _ => (LOWER, 0.0),
        });
        let pieces = ramps.pieces();
        assert!(pieces.iter().any(|piece| piece.foot[0][0] < 6.5));
        let over_gap = |piece: &RampPiece| (7.05..7.35).contains(&piece.foot[0][0]);
        assert!(!pieces.iter().any(over_gap));
        // Bumps that no wheel notices get none.
        let ramps = along(20.0, |x| if x > 8.0 { (UPPER, 0.02) } else { (LOWER, 0.0) });
        assert_eq!(ramps.pieces(), []);
        let ramps = along(20.0, |x| if x > 8.0 { (UPPER, 0.1) } else { (LOWER, 0.0) });
        assert!(!ramps.pieces().is_empty());
    }
}
