//! Finds the surface that a wheel stands on, on a structure that moves and breaks.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use bh_fea::{MaterialPoint, Mesh, Motion, Vec2};
use bh_model::Route;

use crate::overlaps::Overlaps;
use crate::ramps::{On, Place, Ramps};

/// The highest step a vehicle can drive up, in metres. A deck that is centred on its line
/// starts half its height above the ground when it is drawn level with it, and its whole height if
/// all of it lies above the line.
/// PLACEHOLDER: plausible for a truck, not tuned.
pub(crate) const CLIMB: f64 = 1.1;
/// Metres above the road that must be free where it ends, or the vehicle stops there.
/// PLACEHOLDER: about the height of a truck's bonnet.
const HEADROOM: f64 = 2.0;
/// How far apart to look for the road, in metres. Less than the shortest side of an element.
pub(crate) const LOOK: f64 = 0.05;
/// How many of those make a metre.
const METRE: usize = 20;
/// How far past the ends of the route to look for road, at most, in metres.
const PAST: f64 = 10.0;
/// The widest gap that a wheel rolls over instead of into, in metres, and as a number of places.
/// Square ends of members that meet at an angle leave such gaps.
const GAP: f64 = 0.6;
const GAP_PLACES: usize = 12;

/// Where the nodes of a mesh are: as built, or moved.
pub(crate) trait Pose {
    fn mesh(&self) -> &Mesh;
    /// Where a node will be `ahead` seconds from now.
    fn node(&self, node: usize, ahead: f64) -> Vec2;
}

impl Pose for Mesh {
    fn mesh(&self) -> &Mesh {
        self
    }

    fn node(&self, node: usize, _: f64) -> Vec2 {
        self.nodes[node]
    }
}

impl Pose for Motion {
    fn mesh(&self) -> &Mesh {
        &self.model().mesh
    }

    fn node(&self, node: usize, ahead: f64) -> Vec2 {
        let (built, moved) = (self.mesh().nodes[node], self.displacements()[node]);
        let velocity = self.velocities()[node];
        [0, 1].map(|c| built[c] + moved[c] + ahead * velocity[c])
    }
}

/// The surface under one wheel.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Ground {
    pub height: f64,
    /// Rise for each metre to the right.
    pub slope: f64,
    /// How fast the material there moves up, in m/s.
    pub rising: f64,
    /// The place on the structure, or `None` for fixed road.
    pub at: Option<MaterialPoint>,
    /// Whether this is part of the road.
    pub is_road: bool,
}

/// A side of an element, by its number: 0 is the bottom, then anticlockwise.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Side {
    pub element: usize,
    pub number: usize,
}

impl Side {
    /// One end, the middle and the other end.
    pub fn nodes(self, mesh: &Mesh) -> [usize; 3] {
        let nodes = mesh.elements[self.element].nodes;
        [self.number, self.number + 4, (self.number + 1) % 4].map(|i| nodes[i])
    }
}

/// The sides of elements that face the open, which change when something breaks. Only those that
/// vehicles may drive on.
pub(crate) struct Surface {
    /// Elements that vehicles take no notice of.
    ignored: Vec<Range<usize>>,
    open: Vec<Side>,
    /// The sides that make up the road. They stay road wherever they end up.
    road: BTreeSet<Side>,
    /// Where something too high to drive up stands in the way, if the road ends at one.
    wall: Option<f64>,
    /// Places where the road bends, and by how much: the change in its rise for each metre.
    bends: Vec<(f64, f64)>,
    ramps: Ramps,
    /// How many nodes the mesh had. Every break adds some.
    nodes: usize,
}

impl Surface {
    /// Picks the way for a route over the structure as built, so that it is the one the player saw.
    /// It does not depend on how far the structure sags at rest.
    pub fn new(structure: &Motion, ways: &Ways, route: &Route) -> Self {
        let open = drivable_sides(structure.mesh(), &ways.ignored);
        let Way {
            road,
            wall,
            bends,
            ramps,
            ..
        } = find_road(structure.mesh(), &ways.overlaps, &open, route);
        Self {
            road,
            wall,
            bends,
            ramps,
            open,
            ignored: ways.ignored.clone(),
            nodes: structure.model().mesh.nodes.len(),
        }
    }

    pub fn wall(&self) -> Option<f64> {
        self.wall
    }

    /// Bends and steps in the road as it was before the test, from left to right.
    pub fn bends(&self) -> &[(f64, f64)] {
        &self.bends
    }

    pub fn ramps(&self) -> &Ramps {
        &self.ramps
    }

    /// Call before looking, whenever the structure may have broken.
    pub fn follow(&mut self, structure: &Motion) {
        let mesh = &structure.model().mesh;
        if mesh.nodes.len() != self.nodes {
            self.nodes = mesh.nodes.len();
            self.open = drivable_sides(mesh, &self.ignored);
        }
    }

    /// The surface under a wheel at `x`. Where there is no road, the wheel rests on road that is near
    /// enough on either side to hold it.
    pub fn under_wheel(
        &self,
        structure: &Motion,
        x: f64,
        between: [f64; 2],
        ahead: f64,
    ) -> Option<Ground> {
        let below = self.at(structure, x, between, ahead);
        if below.is_some_and(|ground| ground.is_road) {
            return below;
        }
        [0.25, 0.5]
            .into_iter()
            .find_map(|share| {
                [-share * GAP, share * GAP]
                    .into_iter()
                    .filter_map(|aside| self.at(structure, x + aside, between, ahead))
                    .filter(|ground| ground.is_road)
                    .max_by(|a, b| a.height.total_cmp(&b.height))
            })
            .or(below)
    }

    /// The surface at `x` between two heights, where it will be after `ahead` seconds. It is the
    /// road if that is there, or else the highest.
    pub fn at(&self, structure: &Motion, x: f64, between: [f64; 2], ahead: f64) -> Option<Ground> {
        (self.open.iter())
            .filter_map(|&side| Some((side, cross(structure, side, x, ahead)?)))
            .map(|(side, crossing)| {
                let MaterialPoint { element, local } = crossing.at;
                let built = structure.mesh().position(element, local);
                let [rise, slope] = self.ramps.on(On::Side(side), built);
                let with_ramp = Crossing {
                    height: crossing.height + rise,
                    slope: crossing.slope + slope,
                    ..crossing
                };
                (side, with_ramp)
            })
            .filter(|(_, c)| c.faces_up && (between[0]..=between[1]).contains(&c.height))
            .max_by(|(a, p), (b, q)| {
                let is_road = |side| self.road.contains(side);
                (is_road(a).cmp(&is_road(b))).then(p.height.total_cmp(&q.height))
            })
            .map(|(side, crossing)| Ground {
                height: crossing.height,
                slope: crossing.slope,
                rising: structure.velocity_at(crossing.at)[1],
                at: Some(crossing.at),
                is_road: self.road.contains(&side),
            })
    }
}

/// Which parts of a structure a vehicle can drive on, and which of them pass each other. By default
/// it can drive on everything.
#[derive(Debug, Clone, Default)]
pub(crate) struct Ways {
    pub overlaps: Overlaps,
    /// Elements that vehicles take no notice of.
    pub ignored: Vec<Range<usize>>,
}

pub(crate) fn drivable_sides(mesh: &Mesh, ignored: &[Range<usize>]) -> Vec<Side> {
    let mut open = open_sides(mesh);
    open.retain(|side| !ignored.iter().any(|part| part.contains(&side.element)));
    open
}

/// The way that a vehicle takes.
pub(crate) struct Way {
    pub road: BTreeSet<Side>,
    /// How far along the route it gets.
    pub end: f64,
    /// Metres that it goes up and down, with what else counts as that.
    pub effort: f64,
    /// Where something too high to drive up stands in the way, if the road ends at one.
    pub wall: Option<f64>,
    /// An element of what stands there.
    pub blocker: Option<usize>,
    /// Places where the road bends, and by how much, once it has its ramps.
    pub bends: Vec<(f64, f64)>,
    pub ramps: Ramps,
}

/// What a metre inside something else counts for, in metres up or down. Enough to keep to the top of
/// a deck instead of a beam buried in it, and little enough to pass an arch instead of driving over it.
const HIDDEN: f64 = 0.25;

/// A surface at one place along the route, as a choice for the driver.
struct Choice {
    height: f64,
    side: Option<Side>,
    /// Whether it runs through the inside of something else there.
    hidden: bool,
    /// How many places further on the road from here can lead.
    reach: usize,
    /// Metres up and down on the way there, with [`HIDDEN`] and gaps counted in.
    effort: f64,
    /// How many places further on the next choice is, and which one there.
    next: Option<(usize, usize)>,
}

/// The road is the way that gets furthest along the route, and of those the one with the least
/// going up and down. It may run through things that come up through it, such as a post or an
/// arch, since these can stand beside the road. But that counts as going up a little, unless the
/// player let the two pass each other.
///
/// Also says where a wall ends it, so that a vehicle stops there instead of driving into the inside
/// of a deck. Where the road just ends, it does not stop.
pub(crate) fn find_road(mesh: &Mesh, overlaps: &Overlaps, open: &[Side], route: &Route) -> Way {
    // What is built can reach past the ends of the route, over the fixed road there.
    let ends = |side: &Side| side.nodes(mesh).map(|node| mesh.nodes[node][0]);
    let past = |metres: f64| (metres.clamp(0.0, PAST) / LOOK).ceil() as usize + 1;
    let left = open.iter().flat_map(ends).fold(route.from.x, f64::min);
    let right = open.iter().flat_map(ends).fold(route.to.x, f64::max);
    let before = past(route.from.x - left);
    let between = ((route.to.x - route.from.x) / LOOK) as usize;
    let count = before + between + past(right - route.to.x);
    let start = route.from.x - before as f64 * LOOK;
    let fixed = |height, hidden| Choice {
        height,
        side: None,
        hidden,
        reach: 0,
        effort: 0.0,
        next: None,
    };
    let mut choices = vec![vec![fixed(route.from.y, false)]];
    choices.extend((1..count).map(|i| {
        let mut found = surfaces(mesh, overlaps, open, start + i as f64 * LOOK);
        let height = match i {
            _ if i <= before => route.from.y,
            _ if i > before + between => route.to.y,
            _ => return found,
        };
        // What lies on the fixed road hides it. What is in it is no road.
        found.retain(|choice| choice.height >= height);
        let hidden = !found.is_empty();
        found.push(fixed(height, hidden));
        found
    }));
    choices.push(vec![fixed(route.to.y, false)]);
    for i in (0..choices.len() - 1).rev() {
        let (here, further) = choices.split_at_mut(i + 1);
        // Straight on, or over a gap.
        let onwards = || {
            (further.iter().take(GAP_PLACES).enumerate())
                .flat_map(|(skipped, there)| there.iter().enumerate().map(move |n| (skipped, n)))
        };
        for choice in &mut here[i] {
            for (skipped, (n, next)) in onwards() {
                let change = (next.height - choice.height).abs();
                if change > CLIMB {
                    continue;
                }
                let reach = next.reach + 1 + skipped;
                let hidden = if next.hidden { HIDDEN * LOOK } else { 0.0 };
                // Skipping is only worth it where going down and up again is further.
                let effort = next.effort + change + hidden + 2.0 * skipped as f64 * LOOK;
                if reach > choice.reach || (reach == choice.reach && effort < choice.effort) {
                    (choice.reach, choice.effort, choice.next) =
                        (reach, effort, Some((skipped + 1, n)));
                }
            }
        }
    }
    let mut road = BTreeSet::new();
    let mut found = Vec::new();
    // What the road ends on, or `None` for fixed road.
    let mut end = None;
    let (mut place, mut chosen) = (0, Some(0));
    while let Some(choice) = chosen {
        let choice = &choices[place][choice];
        road.extend(choice.side);
        end = choice.side;
        found.push(Place {
            on: choice.side.map_or(On::Fixed, On::Side),
            height: choice.height,
        });
        let Some((steps, next)) = choice.next else {
            break;
        };
        // Level with the road on both sides of a gap.
        let rise = choices[place + steps][next].height - choice.height;
        found.extend((1..steps).map(|i| Place {
            on: On::Gap,
            height: choice.height + rise * i as f64 / steps as f64,
        }));
        (place, chosen) = (place + steps, Some(next));
    }
    let x = |place: usize| start + place as f64 * LOOK;
    let ramps = Ramps::new(start, &found);
    let last = found[found.len() - 1].height;
    // The road is level before its first ramp, and after its last.
    let (first, heights) = ramps.heights();
    let level = |height: Option<&f64>| vec![*height.expect("a road has a start"); METRE];
    let longer = [
        level(heights.first()),
        heights.clone(),
        level(heights.last()),
    ]
    .concat();
    let bends = (longer.windows(2 * METRE + 1).enumerate())
        .map(|(place, around)| {
            let bend = around[2 * METRE] - 2.0 * around[METRE] + around[0];
            (first + place as f64 * LOOK, bend.abs())
        })
        .collect();
    if found.len() == choices.len() {
        return Way {
            road,
            end: route.to.x,
            effort: choices[0][0].effort,
            wall: None,
            blocker: None,
            bends,
            ramps,
        };
    }
    // The way ahead is blocked from the last place at which it was still free.
    let (mut wall, mut blocker) = (None, None);
    for place in (1..=found.len()).rev() {
        let height = found.get(place).map_or(last, |place| place.height);
        let Some(by) = blocked(mesh, overlaps, open, end, [x(place), height]) else {
            // The road may end a step short of what blocks it.
            if place < found.len() {
                break;
            }
            continue;
        };
        (wall, blocker) = (Some(x(place)), Some(by));
    }
    Way {
        road,
        end: x(found.len() - 1),
        effort: choices[0][0].effort,
        wall,
        blocker,
        bends,
        ramps,
    }
}

/// An element of something solid on the road at a place, or too close above it. What passes the member
/// that the road is on does not count.
fn blocked(
    mesh: &Mesh,
    overlaps: &Overlaps,
    open: &[Side],
    road: Option<Side>,
    [x, height]: Vec2,
) -> Option<usize> {
    let above: Vec<(Side, Crossing)> = (crossings(mesh, open, x).into_iter())
        .filter(|(_, crossing)| crossing.height > height + 1e-6)
        .filter(|(side, _)| {
            road.is_none_or(|road| !overlaps.passes(road.element, side.element, [x, height]))
        })
        .collect();
    let tops = above.iter().filter(|(_, c)| c.faces_up).count();
    let mut undersides = above.iter().filter(|(_, c)| !c.faces_up);
    let stands = tops > above.len() - tops;
    let hangs = undersides.any(|(_, c)| c.height < height + HEADROOM);
    // They are from the top down.
    (above.last())
        .filter(|_| stands || hangs)
        .map(|(side, _)| side.element)
}

/// Everywhere the vertical line at `x` goes into or out of something, from the top down.
fn crossings(mesh: &Mesh, open: &[Side], x: f64) -> Vec<(Side, Crossing)> {
    let mut found: Vec<(Side, Crossing)> = (open.iter())
        .filter_map(|&side| Some((side, cross(mesh, side, x, 0.0)?)))
        // Where two sides meet, only one of them counts.
        .filter(|(_, crossing)| crossing.left < x)
        .collect();
    found.sort_by(|a, b| b.1.height.total_cmp(&a.1.height));
    found
}

/// Every surface at `x` that faces up, from the top down.
fn surfaces(mesh: &Mesh, overlaps: &Overlaps, open: &[Side], x: f64) -> Vec<Choice> {
    let mut descent = overlaps.descend();
    let mut found = Vec::new();
    for (side, crossing) in crossings(mesh, open, x) {
        if crossing.faces_up {
            found.push(Choice {
                height: crossing.height,
                side: Some(side),
                hidden: descent.enter(side.element, mesh.position(side.element, crossing.at.local)),
                reach: 0,
                effort: 0.0,
                next: None,
            });
        } else {
            descent.leave(side.element);
        }
    }
    found
}

/// How steep a side is from end to end, as rise for each metre, or `None` if it faces down.
pub(crate) fn steepness(mesh: &Mesh, side: Side) -> Option<f64> {
    let [a, _, b] = side.nodes(mesh).map(|node| mesh.nodes[node]);
    // Going round an element anticlockwise, the material is on the left.
    (b[0] < a[0]).then(|| ((b[1] - a[1]) / (b[0] - a[0])).abs())
}

pub(crate) fn open_sides(mesh: &Mesh) -> Vec<Side> {
    // A side is told apart by the node in its middle, which no other side has.
    let mut open = BTreeMap::new();
    for (element, e) in mesh.elements.iter().enumerate() {
        for number in 0..4 {
            let middle = e.nodes[number + 4];
            if open.insert(middle, Side { element, number }).is_some() {
                open.remove(&middle);
            }
        }
    }
    open.into_values().collect()
}

/// Where a side meets a vertical line.
struct Crossing {
    height: f64,
    slope: f64,
    faces_up: bool,
    at: MaterialPoint,
    /// Where the side begins, at its left.
    left: f64,
}

/// Where a side is crossed by the vertical line at `x`, `ahead` seconds from now.
fn cross(structure: &impl Pose, side: Side, x: f64, ahead: f64) -> Option<Crossing> {
    let Side { element, number } = side;
    let [a, m, b] = (side.nodes(structure.mesh())).map(|node| structure.node(node, ahead));
    let left = a[0].min(b[0]);
    if !(left..=a[0].max(b[0])).contains(&x) {
        return None;
    }
    // The side is the curve m + s·turn + s²·bend for s from -1 to 1.
    let turn: Vec2 = [0, 1].map(|c| (b[c] - a[c]) / 2.0);
    let bend: Vec2 = [0, 1].map(|c| (a[c] + b[c]) / 2.0 - m[c]);
    let gap = m[0] - x;
    let root = (turn[0] * turn[0] - 4.0 * bend[0] * gap).sqrt();
    // The root that stays finite as the side becomes straight.
    let s = -2.0 * gap / (turn[0] + root.copysign(turn[0]));
    if s.is_nan() || s.abs() > 1.0 + 1e-9 {
        return None;
    }
    let s = s.clamp(-1.0, 1.0);
    let run = turn[0] + 2.0 * bend[0] * s;
    let local = match number {
        0 => [s, -1.0],
        1 => [1.0, s],
        2 => [-s, 1.0],
        _ => [-1.0, -s],
    };
    Some(Crossing {
        height: m[1] + s * turn[1] + s * s * bend[1],
        slope: (turn[1] + 2.0 * bend[1] * s) / run,
        // Going round an element anticlockwise, the material is on the left.
        faces_up: turn[0] < 0.0,
        at: MaterialPoint { element, local },
        left,
    })
}

#[cfg(test)]
mod tests {
    use bh_fea::{IsotropicElastic, Loads, Model, Section, Strength};
    use bh_model::{Joint, JointType, Outline, PartId, Point};

    use super::*;

    const ANYWHERE: [f64; 2] = [f64::NEG_INFINITY, f64::INFINITY];

    /// Loose shapes, from functions of (along, across).
    fn motion(shapes: &[&dyn Fn(f64, f64) -> Vec2]) -> Motion {
        let mut model = Model::default();
        model.sections.push(Section {
            material: IsotropicElastic::new(1e9, 0.3).unwrap(),
            thickness: 1.0,
        });
        for shape in shapes {
            model.mesh.append(&Mesh::mapped(6, 2, 0, shape));
        }
        Motion::new(model, &[1000.0], 0.0).unwrap()
    }

    fn road_over(structure: &Motion, from: Vec2, to: Vec2) -> Surface {
        let [from, to] = [from, to].map(|[x, y]| Point { x, y });
        Surface::new(structure, &Ways::default(), &Route { from, to })
    }

    fn look(structure: &Motion, x: f64, between: [f64; 2]) -> Option<Ground> {
        road_over(structure, [0.0, 0.0], [6.0, 0.0]).at(structure, x, between, 0.0)
    }

    #[test]
    fn finds_the_top_of_a_slope_and_not_its_underside_or_inside() {
        let slope = |s: f64, t: f64| [6.0 * s, 1.5 * s + t];
        let structure = motion(&[&slope]);
        for x in [0.0, 0.3, 1.0, 4.7, 6.0] {
            let ground = look(&structure, x, ANYWHERE).unwrap();
            assert!((ground.height - (1.0 + 0.25 * x)).abs() < 1e-12);
            assert!((ground.slope - 0.25).abs() < 1e-12);
            let at = ground.at.unwrap();
            let there = structure.model().mesh.position(at.element, at.local);
            assert!((there[0] - x).abs() < 1e-9 && (there[1] - ground.height).abs() < 1e-9);
        }
        assert_eq!(look(&structure, 6.1, ANYWHERE), None);
        // Only the middle and the underside are this low.
        assert_eq!(look(&structure, 3.0, [0.0, 1.7]), None);
    }

    #[test]
    fn finds_the_top_whichever_way_a_shape_is_drawn() {
        // Half a ring of radius 5 to 6, from left to right and back.
        let ring = |angle: f64, radius: f64| [radius * angle.cos(), radius * angle.sin()];
        let forth = |s: f64, t: f64| ring(3.0 - 2.9 * s, 5.0 + t);
        let back = |s: f64, t: f64| ring(0.1 + 2.9 * s, 6.0 - t);
        for structure in [motion(&[&forth]), motion(&[&back])] {
            for x in [-4.0f64, 0.1, 3.3] {
                let ground = look(&structure, x, ANYWHERE).unwrap();
                let height = (36.0 - x * x).sqrt();
                assert!((ground.height - height).abs() < 2e-3);
                assert!((ground.slope + x / height).abs() < 2e-2);
            }
        }
    }

    /// The height of the road, looked for from top to bottom.
    fn road_height(surface: &Surface, structure: &Motion, x: f64) -> f64 {
        surface.at(structure, x, ANYWHERE, 0.0).unwrap().height
    }

    #[test]
    fn the_road_follows_the_deck_through_what_stands_beside_it() {
        let deck = |s: f64, t: f64| [20.0 * s, t - 1.0];
        let post = |s: f64, t: f64| [6.5 - t, 8.0 * s - 4.0];
        let arch = |s: f64, t: f64| [20.0 * s, 24.0 * s * (1.0 - s) + t - 2.0];
        let structure = motion(&[&deck, &post, &arch]);
        let surface = road_over(&structure, [0.0, 0.0], [20.0, 0.0]);
        for x in [0.5, 2.1, 6.0, 10.0, 18.3] {
            assert!(road_height(&surface, &structure, x).abs() < 1e-9, "at {x}");
        }
    }

    #[test]
    fn the_road_takes_an_arch_that_leads_on_where_level_ground_ends() {
        let ground = |s: f64, t: f64| [4.0 * s, 4.0 * t - 4.0];
        let arch = |s: f64, t: f64| [2.0 + 16.0 * s, 16.0 * s * (1.0 - s) + t - 1.5];
        let structure = motion(&[&ground, &arch]);
        let surface = road_over(&structure, [0.0, 0.0], [20.0, 0.0]);
        assert_eq!(road_height(&surface, &structure, 1.0), 0.0);
        assert!((road_height(&surface, &structure, 10.0) - 3.5).abs() < 0.02);
        // Off the ground before its end, or it would be too high to get onto.
        assert!(road_height(&surface, &structure, 3.9) > 0.5);
    }

    #[test]
    fn the_road_is_on_top_of_a_deck_and_not_on_a_beam_inside_it() {
        // The way over the beam goes up and down less.
        let beam = |s: f64, t: f64| [20.0 * s, 0.5 * t - 0.4];
        let deck = |s: f64, t: f64| [20.0 * s, t - 0.5];
        for structure in [motion(&[&beam, &deck]), motion(&[&deck, &beam])] {
            let surface = road_over(&structure, [0.0, 0.0], [20.0, 0.0]);
            // Looking for the surface would find the deck either way, so look at the choice.
            let mesh = &structure.model().mesh;
            assert!(!surface.road.is_empty());
            assert!(surface.road.iter().all(|side| {
                let middle = mesh.elements[side.element].nodes[side.number + 4];
                (mesh.nodes[middle][1] - 0.5).abs() < 1e-9
            }));
        }
    }

    #[test]
    fn a_wall_stands_only_where_the_road_ends_at_something_solid() {
        let ground = |s: f64, t: f64| [4.0 * s, 4.0 * t - 4.0];
        let wall_with = |other: &dyn Fn(f64, f64) -> Vec2| {
            let structure = motion(&[&ground, other]);
            road_over(&structure, [0.0, 0.0], [20.0, 0.0]).wall()
        };
        let near = |wall: Option<f64>, x: f64| wall.is_some_and(|w| (w - x).abs() < 0.1);
        // Starts on the ground, right behind it, and above it without room to pass under.
        assert!(near(
            wall_with(&|s, t| [2.0 + 18.0 * s, 3.0 * t - 1.0]),
            2.0
        ));
        assert!(near(
            wall_with(&|s, t| [4.0 + 16.0 * s, 3.0 * t - 1.0]),
            4.0
        ));
        assert!(near(wall_with(&|s, t| [2.0 + 18.0 * s, t + 0.5]), 2.0));
        // High enough to pass under, a post on the way to the edge, and a way across.
        assert_eq!(wall_with(&|s, t| [2.0 + 18.0 * s, t + 5.0]), None);
        assert_eq!(wall_with(&|s, t| [2.5 - t, 8.0 * s - 4.0]), None);
        assert_eq!(wall_with(&|s, t| [2.0 + 18.0 * s, t - 0.5]), None);
    }

    #[test]
    fn a_wall_does_not_stand_where_something_passes_the_road() {
        // The road ends inside a tall pillar.
        let deck = |s: f64, t: f64| [4.0 * s, t - 1.0];
        let pillar = |s: f64, t: f64| [6.0 - 3.0 * t, 8.0 * s - 4.0];
        let structure = motion(&[&deck, &pillar]);
        let [from, to] = [0.0, 20.0].map(|x| Point { x, y: 0.0 });
        let wall_if = |joint| {
            let corners = [(3.0, -1.0), (4.0, -1.0), (4.0, 0.0), (3.0, 0.0)];
            let joint = Joint {
                kept: PartId::Member(0),
                edge: vec![],
                between: [PartId::Member(0), PartId::Member(1)],
                near: to,
                joint,
                region: Outline {
                    boundary: corners.map(|(x, y)| Point { x, y }).to_vec(),
                    holes: vec![],
                },
                choices: vec![joint],
            };
            let overlaps = Overlaps::new(vec![0..12, 12..24], &[joint], |_| [0, 1]);
            let ways = Ways {
                overlaps,
                ..Ways::default()
            };
            Surface::new(&structure, &ways, &Route { from, to }).wall()
        };
        assert!(wall_if(JointType::Merged).is_some());
        assert_eq!(wall_if(JointType::Separate), None);
    }

    #[test]
    fn a_break_opens_new_sides() {
        // The second one is not for vehicles, before and after.
        let mut structure = motion(&[&|s, t| [6.0 * s, t], &|s, t| [6.0 * s, t - 3.0]]);
        let each = structure.mesh().elements.len() / 2;
        let ways = Ways {
            ignored: std::iter::once(each..2 * each).collect(),
            ..Ways::default()
        };
        let [from, to] = [0.0, 6.0].map(|x| Point { x, y: 0.0 });
        let mut surface = Surface::new(&structure, &ways, &Route { from, to });
        let before = surface.open.len();
        let mut pull = Loads::new(structure.model());
        pull.body(structure.model(), |e| match e {
            _ if e >= each => [0.0; 2],
            _ if e < each / 2 => [-1e6, 0.0],
            _ => [1e6, 0.0],
        })
        .unwrap();
        structure.step(&pull, 0.01).unwrap();
        let weak = Strength {
            tension: 1.0,
            compression: f64::INFINITY,
        };
        assert_eq!(structure.crack(&[weak]), Ok(1));
        surface.follow(&structure);
        assert_eq!(surface.open.len(), before + 2);
    }

    #[test]
    fn looks_ahead_along_the_movement() {
        let mut structure = motion(&[&|s, t| [6.0 * s, t]]);
        let mut pull = Loads::new(structure.model());
        pull.body(structure.model(), |_| [0.0, 1000.0]).unwrap();
        structure.step(&pull, 0.5).unwrap();
        let surface = road_over(&structure, [0.0, 0.0], [6.0, 0.0]);
        let now = surface.at(&structure, 3.0, ANYWHERE, 0.0).unwrap();
        let soon = surface.at(&structure, 3.0, ANYWHERE, 0.1).unwrap();
        assert!((now.rising - 0.5).abs() < 1e-6);
        assert!((soon.height - now.height - 0.05).abs() < 1e-6);
    }

    #[test]
    fn a_ramp_moves_with_what_it_lies_on() {
        // A block of 1 m on the right half of a deck. All of it moves right and up.
        let deck = |s: f64, t: f64| [20.0 * s, t - 1.0];
        let block = |s: f64, t: f64| [10.0 + 10.0 * s, 1.5 * t - 0.5];
        let mut structure = motion(&[&deck, &block]);
        let surface = road_over(&structure, [0.0, 0.0], [20.0, 0.0]);
        // As high as the block, 3 m before it begins, with 0.5 m of that to bend.
        let before = surface.at(&structure, 7.0, ANYWHERE, 0.0).unwrap();
        assert!((before.height - 0.375).abs() < 0.02, "{before:?}");
        assert!((before.slope - 0.25).abs() < 1e-6);
        let mut pull = Loads::new(structure.model());
        pull.body(structure.model(), |_| [2000.0, 1000.0]).unwrap();
        structure.step(&pull, 0.5).unwrap();
        let [right, up] = structure.displacements()[0];
        assert!(right > 0.4 && up > 0.2);
        let after = surface.at(&structure, 7.0 + right, ANYWHERE, 0.0).unwrap();
        assert!(
            (after.height - before.height - up).abs() < 1e-6,
            "{after:?}"
        );
    }

    #[test]
    fn a_deck_that_reaches_past_the_route_is_road_there_too() {
        let deck = |s: f64, t: f64| [30.0 * s - 5.0, t - 0.5];
        let surface = road_over(&motion(&[&deck]), [0.0, 0.0], [20.0, 0.0]);
        // Its ramps are in front of it, on the fixed road.
        for x in [-6.5, 26.5] {
            let rise = surface.ramps().on(On::Fixed, [x, 0.0])[0];
            assert!((rise - 0.25).abs() < 0.02, "{rise}");
        }
        for x in [-4.0, -1.0, 10.0, 21.0, 24.0] {
            let rise = surface.ramps().on(On::Fixed, [x, 0.0])[0];
            assert_eq!(rise, 0.0);
        }
        // Not if it is in the ground.
        let sunk = |s: f64, t: f64| [30.0 * s - 5.0, t - 1.2];
        let surface = road_over(&motion(&[&sunk]), [0.0, 0.0], [20.0, 0.0]);
        assert_eq!(surface.ramps().on(On::Fixed, [-4.0, 0.0])[0], 0.0);
        assert!(!surface.road.is_empty());
    }
}
