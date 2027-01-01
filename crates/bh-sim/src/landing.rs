//! Where falling pieces come to lie: they join the ground at each node that reaches it. The joints
//! are soft, slip when pulled along the ground too hard, and never hold a piece down.
//!
//! This is for the looks of a collapse. What still rests on the ground it was built on, or is joined to
//! it, is left alone unless it reaches the floor, so this has no part in how a structure stands. `docs/tech/collapse.md` explains it.

use std::collections::BTreeMap;

use bh_fea::{Hold, Loads, Mesh, Motion, Slide, Vec2};

use crate::build::{GRAVITY, Parts};

// PLACEHOLDER: the numbers below are by eye.

/// How far a piece sinks in where one node carries all of it, in metres.
const SINK: f64 = 0.03;
/// The ground gives way where a node is further than this from where its joint wants it, in metres. Without
/// that, a deep node near a ridge can be thrown to its other side.
const MOST: f64 = 0.3;
/// Share of the friction at which a piece on one node would only just not bounce.
const DAMPING: f64 = 1.0;
/// How hard the ground holds a node back along itself, as a share of how hard the node presses.
const GRIP: f64 = 1.0;
/// How far a node has to go into the ground before it joins, in metres. More than what rests on the
/// ground moves by itself.
const GIVE: f64 = 0.01;
/// A node can fall once it has moved this far, in metres, and nothing has held it up for `LET_GO` steps.
/// A vehicle can make a deck hop for a shorter time.
const FALLEN: f64 = 0.3;
const LET_GO: u32 = 12;
/// What is still held up, such as half a broken bridge that hangs on one bank, lands on the floor all the
/// same. It lands on the ground of the anchors only once it has moved this far, which is further than a
/// deck goes with soft ground that slides.
const HANGING: f64 = 3.0;
/// What was built deeper than this in the ground of an anchor, in metres, such as the foot of an arch,
/// falls out of that freely. It would wedge itself in there instead, and can crush soft ground so much
/// that the solver finds no way on.
const BURIED: f64 = 0.1;
/// Road that is still held up lies on the ground if its own piece is held there within this distance, in
/// metres. That is more than the height of most decks.
const NEAR: f64 = 1.2;
/// How far ground moves before its surface is looked at again, in metres.
const STALE: f64 = 0.02;
/// How far the land goes on at both ends, in metres.
const FAR: f64 = 1e5;

pub(crate) struct Landing {
    /// See [`bh_model::Site::floor`].
    floor: Option<f64>,
    /// What hung together when it was last looked at.
    groups: Groups,
    land: Option<Land>,
    /// Where the nodes of the ground were when `land` was made.
    seen: Vec<Vec2>,
    /// How deep each node that falls has been in the ground ever since, such as where a member was built
    /// into it. `None` for all others.
    sunk: Vec<Option<f64>>,
    /// Whether each node was built deep in the ground. Found once something falls.
    buried: Vec<bool>,
    /// For how many steps nothing has held up each node.
    let_go: Vec<u32>,
    joined: BTreeMap<usize, Joined>,
    /// For each element, whether it has come to lie with others that it hangs together with. Empty until
    /// anything has.
    lies: Vec<bool>,
}

/// How a node is joined to the ground.
struct Joined {
    hold: Hold,
    /// Away from the ground.
    normal: Vec2,
}

impl Landing {
    pub fn new(floor: Option<f64>) -> Self {
        Self {
            floor,
            groups: Groups::default(),
            land: None,
            seen: Vec::new(),
            sunk: Vec::new(),
            buried: Vec::new(),
            let_go: Vec::new(),
            joined: BTreeMap::new(),
            lies: Vec::new(),
        }
    }

    /// Joins what would go into the ground within the next step of `duration` seconds. `weight` is that of
    /// the structure as it is now.
    pub fn catch(&mut self, motion: &mut Motion, parts: &Parts, weight: &Loads, duration: f64) {
        let Some(floor) = self.floor else {
            return;
        };
        let has_begun = !self.sunk.is_empty();
        if !has_begun && !(0..motion.displacements().len()).any(|node| moved(motion, node) > FALLEN)
        {
            return;
        }
        if !self.groups.are_of(motion) {
            self.groups = Groups::of(motion, parts, weight);
            self.land = None;
        }
        if !has_begun {
            let built = Land::new(&tops(motion, &self.groups.held_ground, built), floor);
            self.buried = (0..motion.displacements().len())
                .map(|node| {
                    let spot = built
                        .as_ref()
                        .and_then(|land| land.under(self::built(motion, node)));
                    spot.is_some_and(|spot| spot.depth > BURIED)
                })
                .collect();
        }
        let before = self.sunk.len();
        for node in before..motion.displacements().len() {
            if !has_begun {
                self.sunk.push(None);
                self.let_go.push(0);
                continue;
            }
            // A copy has been where its original was.
            let original = motion.node_among_first(before, node);
            self.sunk.push(self.sunk[original]);
            self.let_go.push(self.let_go[original]);
            self.buried.push(self.buried[original]);
        }
        let held_up = self.groups.held_up(motion);
        for (steps, is_held_up) in self.let_go.iter_mut().zip(held_up) {
            *steps = if is_held_up { 0 } else { *steps + 1 };
        }
        let falling: Vec<usize> = (0..self.sunk.len())
            .filter(|&node| self.groups.weights[node] > 0.0)
            .filter(|&node| self.sunk[node].is_some() || moved(motion, node) > FALLEN)
            .collect();
        if falling.is_empty() {
            return;
        }
        self.look_at_land(motion, parts, floor);
        let Some(land) = &self.land else {
            (motion.set_holds(Vec::new())).expect("nothing can be wrong with none");
            return;
        };
        for node in falling {
            if self.joined.contains_key(&node) {
                continue;
            }
            let (at, velocity) = (position(motion, node), motion.velocities()[node]);
            let next = [0, 1].map(|c| at[c] + duration * velocity[c]);
            let next_spot = land.under(next);
            let is_falling = self.sunk[node].is_some()
                || self.let_go[node] >= LET_GO
                || moved(motion, node) > HANGING
                || next_spot
                    .as_ref()
                    .is_some_and(|spot| spot.surface[1] <= floor);
            if !is_falling {
                continue;
            }
            let sunk = match self.sunk[node] {
                Some(0.0) => 0.0,
                before => {
                    let depth = land.under(at).map_or(0.0, |spot| spot.depth);
                    before.map_or(depth, |before| before.min(depth))
                }
            };
            self.sunk[node] = Some(sunk);
            // Until it has come out of it.
            let is_through =
                |spot: &Spot| self.buried[node] && sunk > GIVE && spot.surface[1] > floor;
            let Some(spot) = next_spot.filter(|spot| spot.depth > sunk + GIVE && !is_through(spot))
            else {
                continue;
            };
            let weight = self.groups.weights[node];
            let stiffness = weight / SINK;
            let hold = Hold {
                node,
                to: spot.at_depth(sunk + GIVE),
                stiffness,
                damping: 2.0 * DAMPING * (stiffness * weight / GRAVITY).sqrt(),
                slide: None,
            };
            let normal = spot.normal;
            self.joined.insert(node, Joined { hold, normal });
        }
        (motion.set_holds(self.joined.values().map(|joined| joined.hold).collect()))
            .expect("one finite hold for each node");
    }

    /// Lets go of what was lifted off in the last step, and lets slip what was pulled along too hard until
    /// it has come to a stop.
    pub fn settle(&mut self, motion: &Motion) {
        let Some(land) = &self.land else {
            return;
        };
        let sunk = &self.sunk;
        self.joined.retain(|&node, Joined { hold, normal }| {
            let (at, velocity) = (position(motion, node), motion.velocities()[node]);
            let stretch = [0, 1].map(|c| hold.to[c] - at[c]);
            let share = MOST / stretch[0].hypot(stretch[1]);
            if share < 1.0 {
                hold.to = [0, 1].map(|c| at[c] + share * stretch[c]);
            }
            let force = hold.force(at, velocity);
            let pressing = dot(force, *normal);
            if pressing <= 0.0 {
                return false;
            }
            let along = across(force, *normal);
            let pull = along[0].hypot(along[1]);
            let most = GRIP * pressing;
            hold.slide = match hold.slide {
                None if pull <= most => return true,
                None => Some(along.map(|c| c * most / pull)),
                Some(Slide { drag, .. }) => {
                    let moves = across(velocity, *normal);
                    let speed = moves[0].hypot(moves[1]);
                    // Friction would push it back.
                    (dot(moves, drag) < 0.0).then(|| moves.map(|c| -c * most / speed))
                }
            }
            .map(|drag| Slide {
                normal: *normal,
                drag,
            });
            // Straight below or above where it is now.
            let above = dot([at[0] - hold.to[0], at[1] - hold.to[1]], *normal);
            let Some(spot) = land.under([0, 1].map(|c| at[c] - above * normal[c])) else {
                return false;
            };
            hold.to = spot.at_depth(sunk[node].unwrap_or(0.0) + GIVE);
            *normal = spot.normal;
            if let Some(slide) = &mut hold.slide {
                slide.normal = spot.normal;
            }
            true
        });
        self.find_what_lies(motion);
    }

    /// Whether an element no longer breaks, because its piece has landed. Going on to shatter there takes
    /// several times longer to work out than the whole fall, and shows little.
    pub fn spares(&self, element: usize) -> bool {
        self.lies.get(element).is_some_and(|lies| *lies)
    }

    /// Whether the road at a place on this element has come down and lies on the ground. Either its whole
    /// piece does, or the part of it below that place.
    pub fn has_brought_down(&self, motion: &Motion, element: usize, at: Vec2) -> bool {
        if self.joined.is_empty() {
            return false;
        }
        let node = motion.model().mesh.elements[element].nodes[0];
        let groups = &self.groups;
        // A copy from the last break, which is looked at in the next step.
        let Some(&piece) = groups.of_nodes.get(node) else {
            return false;
        };
        let has_let_go = self.let_go[node] >= LET_GO;
        (self.joined.iter())
            .filter(|(other, _)| groups.of_nodes[**other] == piece)
            .any(|(_, Joined { hold, .. })| {
                has_let_go || (hold.to[0] - at[0]).hypot(hold.to[1] - at[1]) < NEAR
            })
    }

    /// A piece that still hangs on to the ground it was built on does not count, and nor does what does
    /// not fall. Either can still be a part of a bridge that stands.
    fn find_what_lies(&mut self, motion: &Motion) {
        self.lies.clear();
        if self.joined.is_empty() {
            return;
        }
        let groups = &self.groups;
        let mut has_landed = vec![false; groups.of_nodes.len()];
        for &node in self.joined.keys() {
            has_landed[groups.of_nodes[node]] = groups.is_loose[groups.of_nodes[node]];
        }
        self.lies
            .extend(motion.model().mesh.elements.iter().map(|element| {
                has_landed[groups.of_nodes[element.nodes[0]]]
                    && element.nodes.iter().any(|&node| self.sunk[node].is_some())
            }));
    }

    /// Finds the surface again if the ground has broken or slid since.
    fn look_at_land(&mut self, motion: &Motion, parts: &Parts, floor: f64) {
        let now = &motion.displacements()[parts.ground_nodes()];
        let has_slid =
            || (now.iter().zip(&self.seen)).any(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1]) > STALE);
        if self.land.is_some() && !has_slid() {
            return;
        }
        self.seen = now.to_vec();
        self.land = Land::new(&tops(motion, &self.groups.held_ground, position), floor);
        // Nothing stays joined to ground that is gone.
        let land = &self.land;
        self.joined
            .retain(|_, joined| (land.as_ref()).is_some_and(|l| l.under(joined.hold.to).is_some()));
    }
}

fn built(motion: &Motion, node: usize) -> Vec2 {
    motion.model().mesh.nodes[node]
}

/// Where a node is now.
fn position(motion: &Motion, node: usize) -> Vec2 {
    let (built, moved) = (
        motion.model().mesh.nodes[node],
        motion.displacements()[node],
    );
    [built[0] + moved[0], built[1] + moved[1]]
}

/// How far a node is from where it was built, in metres.
fn moved(motion: &Motion, node: usize) -> f64 {
    let [x, y] = motion.displacements()[node];
    x.hypot(y)
}

fn dot(a: Vec2, b: Vec2) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// The part of `a` that is square to `normal`.
fn across(a: Vec2, normal: Vec2) -> Vec2 {
    let share = dot(a, normal);
    [0, 1].map(|c| a[c] - share * normal[c])
}

/// What hangs together at one moment.
#[derive(Default)]
struct Groups {
    /// How many ties there were. Together with the number of nodes this tells whether anything has come
    /// apart since, because neither ever goes back.
    ties: usize,
    /// The group of each node, which is the number of one of its nodes.
    of_nodes: Vec<usize>,
    /// For each group, whether it is joined to no ground that is held. What only rests on it counts as
    /// loose.
    is_loose: Vec<bool>,
    /// For each node, what everything that it is joined to weighs, in newtons. Zero for ground.
    weights: Vec<f64>,
    /// The elements of ground that have not come loose from what holds them.
    held_ground: Vec<usize>,
}

impl Groups {
    fn are_of(&self, motion: &Motion) -> bool {
        self.of_nodes.len() == motion.displacements().len()
            && self.ties == motion.model().all_ties().count()
    }

    /// For each node, whether it is joined to held ground or rests on it, if only through others.
    fn held_up(&self, motion: &Motion) -> impl Iterator<Item = bool> + use<> {
        let elements = &motion.model().mesh.elements;
        let mut parents = self.of_nodes.clone();
        // Stands for all held ground.
        let ground = parents.len();
        parents.push(ground);
        for &element in &self.held_ground {
            link(&mut parents, elements[element].nodes[0], ground);
        }
        for (group, _) in self
            .is_loose
            .iter()
            .enumerate()
            .filter(|(_, loose)| !**loose)
        {
            link(&mut parents, group, ground);
        }
        for push in motion.pushes() {
            let [a, b] = push.at.map(|at| elements[at.element].nodes[0]);
            link(&mut parents, a, b);
        }
        (0..ground).map(move |node| root(&mut parents, node) == root(&mut parents, ground))
    }

    fn of(motion: &Motion, parts: &Parts, weight: &Loads) -> Self {
        let model = motion.model();
        let elements = &model.mesh.elements;
        let mut parents: Vec<usize> = (0..model.mesh.nodes.len()).collect();
        for element in elements {
            for &node in &element.nodes[1..] {
                link(&mut parents, element.nodes[0], node);
            }
        }
        let mut is_held = vec![false; parents.len()];
        for &(node, _) in &model.supports {
            is_held[root(&mut parents, node)] = true;
        }
        let mut is_fixed = |element: usize| is_held[root(&mut parents, elements[element].nodes[0])];
        let held_ground: Vec<usize> = parts.ground_elements().filter(|&e| is_fixed(e)).collect();
        let (to_ground, between): (Vec<_>, Vec<_>) = (model.all_ties())
            .map(|tie| [tie.a.element, tie.b.element])
            .partition(|ends| ends.iter().any(|&e| is_fixed(e)));
        for [a, b] in between {
            link(&mut parents, elements[a].nodes[0], elements[b].nodes[0]);
        }
        let roots: Vec<usize> = (0..parents.len())
            .map(|node| root(&mut parents, node))
            .collect();
        let mut is_loose = vec![true; roots.len()];
        for element in to_ground.into_iter().flatten() {
            is_loose[roots[elements[element].nodes[0]]] = false;
        }
        let mut sums = vec![0.0; roots.len()];
        for (&root, [_, newtons]) in roots.iter().zip(weight.at_nodes()) {
            sums[root] -= newtons;
        }
        let mut weights: Vec<f64> = roots.iter().map(|&root| sums[root]).collect();
        for &element in &held_ground {
            for node in elements[element].nodes {
                weights[node] = 0.0;
            }
        }
        Self {
            ties: model.all_ties().count(),
            of_nodes: roots,
            is_loose,
            weights,
            held_ground,
        }
    }
}

fn link(parents: &mut [usize], a: usize, b: usize) {
    let (a, b) = (root(parents, a), root(parents, b));
    parents[a] = b;
}

fn root(parents: &mut [usize], mut node: usize) -> usize {
    while parents[node] != node {
        parents[node] = parents[parents[node]];
        node = parents[node];
    }
    node
}

/// The sides of these elements that no other of them shares and that face up, with each node where
/// `place` says. Each from left to right.
fn tops(motion: &Motion, elements: &[usize], place: fn(&Motion, usize) -> Vec2) -> Vec<[Vec2; 2]> {
    let mesh: &Mesh = &motion.model().mesh;
    let mut sides: BTreeMap<[usize; 2], Option<[usize; 2]>> = BTreeMap::new();
    for &element in elements {
        let nodes = mesh.elements[element].nodes;
        for side in 0..4 {
            let [a, b] = [nodes[side], nodes[(side + 1) % 4]];
            (sides.entry([a.min(b), a.max(b)]))
                .and_modify(|side| *side = None)
                .or_insert(Some([b, a]));
        }
    }
    // Corners go anticlockwise, so the top of an element goes from right to left.
    (sides.into_values().flatten())
        .map(|ends| ends.map(|node| place(motion, node)))
        .filter(|[left, right]| left[0] < right[0])
        .collect()
}

/// The ground as falling pieces meet it: everything below one line that never goes back to the left.
struct Land {
    line: Vec<Vec2>,
}

/// A place in the ground.
struct Spot {
    /// Metres from the surface.
    depth: f64,
    /// The nearest place on that.
    surface: Vec2,
    /// Away from the ground there.
    normal: Vec2,
}

impl Spot {
    fn at_depth(&self, depth: f64) -> Vec2 {
        [0, 1].map(|c| self.surface[c] - depth * self.normal[c])
    }
}

impl Land {
    /// The highest of these sides everywhere, and the floor between them. The land goes on level at both
    /// ends. `None` without any sides.
    fn new(tops: &[[Vec2; 2]], floor: f64) -> Option<Self> {
        /// Narrower gaps come from rounding, in metres.
        const NARROW: f64 = 1e-6;
        let mut sides = tops.to_vec();
        sides.sort_by(|a, b| a[0][0].total_cmp(&b[0][0]));
        let mut places: Vec<f64> = sides.iter().flatten().map(|p| p[0]).collect();
        places.sort_by(f64::total_cmp);
        places.dedup_by(|b, a| *b - *a < NARROW);
        let mut line: Vec<Vec2> = Vec::new();
        let mut reaching: Vec<[Vec2; 2]> = Vec::new();
        let mut next = sides.into_iter().peekable();
        for pair in places.windows(2) {
            let middle = f64::midpoint(pair[0], pair[1]);
            while let Some(side) = next.next_if(|side| side[0][0] < middle) {
                reaching.push(side);
            }
            reaching.retain(|side| side[1][0] > middle);
            let highest = (reaching.iter())
                .max_by(|a, b| height_on(a, middle).total_cmp(&height_on(b, middle)));
            for &x in pair {
                let y = highest.map_or(floor, |side| height_on(side, x).max(floor));
                add(&mut line, [x, y]);
            }
        }
        let [first, last] = [*line.first()?, *line.last()?];
        line.insert(0, [first[0] - FAR, first[1]]);
        line.push([last[0] + FAR, last[1]]);
        Some(Self { line })
    }

    /// Where a point in the ground is, or `None` if it is above.
    fn under(&self, [x, y]: Vec2) -> Option<Spot> {
        let after = self.line.partition_point(|p| p[0] <= x);
        let here = [
            *self.line.get(after.checked_sub(1)?)?,
            *self.line.get(after)?,
        ];
        let above = height_on(&here, x) - y;
        if above <= 0.0 {
            return None;
        }
        let mut best: Option<Spot> = None;
        for ends in self.line.windows(2) {
            let depth = best.as_ref().map_or(above, |spot| spot.depth);
            if ends[1][0] < x - depth || ends[0][0] > x + depth {
                continue;
            }
            let along = [ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]];
            let length = along[0].hypot(along[1]);
            let from = [x - ends[0][0], y - ends[0][1]];
            let share = (dot(from, along) / (length * length)).clamp(0.0, 1.0);
            let surface = [0, 1].map(|c| ends[0][c] + share * along[c]);
            let depth = (surface[0] - x).hypot(surface[1] - y);
            if best.as_ref().is_none_or(|spot| depth < spot.depth) {
                best = Some(Spot {
                    depth,
                    surface,
                    normal: [-along[1] / length, along[0] / length],
                });
            }
        }
        best
    }
}

/// Adds the next point of a line, without any that are in the way of a straight one.
fn add(line: &mut Vec<Vec2>, point: Vec2) {
    /// Metres. Only rounding.
    const NONE: f64 = 1e-9;
    let is_same = |a: Vec2, b: Vec2| (a[0] - b[0]).abs() < NONE && (a[1] - b[1]).abs() < NONE;
    if line.last().is_some_and(|&last| is_same(last, point)) {
        return;
    }
    if let [.., a, b] = line[..] {
        let [first, second] = [
            [b[0] - a[0], b[1] - a[1]],
            [point[0] - b[0], point[1] - b[1]],
        ];
        let turn = first[0] * second[1] - first[1] * second[0];
        if turn.abs() < NONE && dot(first, second) > 0.0 {
            line.pop();
        }
    }
    line.push(point);
}

/// The height of a side that is not upright, or of the line that it lies on.
fn height_on([a, b]: &[Vec2; 2], x: f64) -> f64 {
    a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_near(a: Vec2, b: Vec2) -> bool {
        (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
    }

    #[test]
    fn the_land_is_the_highest_ground_everywhere_and_the_floor_between() {
        let tops = [
            // One side of two halves, with another layer below it.
            [[0.0, 0.0], [2.0, 0.0]],
            [[2.0, 0.0], [4.0, 0.0]],
            [[0.0, -2.0], [4.0, -2.0]],
            // Up a slope.
            [[6.0, -1.0], [8.0, 1.0]],
        ];
        let land = Land::new(&tops, -3.0).unwrap();
        let expected = [
            [-FAR, 0.0],
            [0.0, 0.0],
            [4.0, 0.0],
            [4.0, -3.0],
            [6.0, -3.0],
            [6.0, -1.0],
            [8.0, 1.0],
            [8.0 + FAR, 1.0],
        ];
        assert_eq!(land.line.len(), expected.len(), "{:?}", land.line);
        assert!(land.line.iter().zip(expected).all(|(a, b)| is_near(*a, b)));
        assert!(Land::new(&[], 0.0).is_none());
    }

    #[test]
    fn a_place_in_the_ground_is_measured_to_the_nearest_surface() {
        let tops = [[[0.0, 0.0], [4.0, 0.0]], [[6.0, 0.0], [9.0, 0.0]]];
        let land = Land::new(&tops, -3.0).unwrap();
        for (at, depth, surface, normal) in [
            ([2.0, -0.5], 0.5, [2.0, 0.0], [0.0, 1.0]),
            ([3.8, -2.0], 0.2, [4.0, -2.0], [1.0, 0.0]),
            ([6.3, -2.0], 0.3, [6.0, -2.0], [-1.0, 0.0]),
            ([5.0, -3.1], 0.1, [5.0, -3.0], [0.0, 1.0]),
            ([-50.0, -1.0], 1.0, [-50.0, 0.0], [0.0, 1.0]),
        ] {
            let spot = land.under(at).unwrap();
            assert!((spot.depth - depth).abs() < 1e-9, "{at:?}: {}", spot.depth);
            assert!(is_near(spot.surface, surface) && is_near(spot.normal, normal));
        }
        assert!(land.under([2.0, 0.1]).is_none() && land.under([5.0, -2.9]).is_none());
    }
}
