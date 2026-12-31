//! The parts that members split each other into, and which of them the player has cut away.
//!
//! Members are split by the whole shapes of what they overlap, also where those are trimmed. So
//! trimming one part never changes what the others are.

use serde::{Deserialize, Serialize};

use crate::geometry::{Combine, combine, distance_to_ring, with_rim};
use crate::joint::{
    ON_THE_EDGE, Part, PartError, PartId, bodies, edge_inside, is_thicker, whole_bodies,
};
use crate::{Outline, Point, Site, Structure};

/// How far cuts reach past what they cut around, in metres. Far more than rounding, and little enough
/// that what ends there still counts as [`ON_THE_EDGE`].
const CUT: f64 = 1e-7;
/// Corners of an edge closer than this are one. Two cuts side by side leave less between them.
const SAME_PLACE: f64 = 5.0 * CUT;
/// How thin a part can be, as a share of the height of the member: finer than what counts as an
/// overlap, because corners of a few centimetres that stick out are what players want to cut off.
/// Curves are drawn with straight steps, and shreds between those must not count.
const THINNEST: f64 = 0.004;
/// A crossing that moved this far, as a share of the length of the members, counts half as much as one
/// that did not move, when there is a choice between several.
const NEAR: f64 = 0.05;
/// The sine of the angle below which members run along each other. Then there is no telling which way
/// one crosses the other.
const ALONGSIDE: f64 = 0.1;
/// How far past a crossing a part is at least, in lengths of the crossing. If it is less, the part is
/// beside the crossing, and neither before nor after it.
const BESIDE: f64 = 0.25;

/// A part of a member that the player has cut away. It is known by what is around it and not by
/// where it is, so it follows when members move, for as long as it still lies between them.
///
/// It splits the member only by the others it names. So it stays whole where something new crosses
/// it. While its part is gone it waits, without effect.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Trim {
    pub member: usize,
    /// What it overlaps.
    pub inside: Vec<PartId>,
    /// What it ends at.
    pub beside: Vec<PartId>,
    /// Which one it is of all parts that these are true for, along the member, from zero.
    pub nth: usize,
    /// How many of those there were when it was cut.
    pub of: usize,
    /// What each of those was like, to find the same one after a change. Empty in designs from before
    /// this was kept. Then the trim waits whenever there are more or fewer.
    #[serde(default)]
    pub among: Vec<Mark>,
}

/// What tells a part from others with the same surroundings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mark {
    /// Where it meets each of what it overlaps, and then of what it ends at. One can cross it twice.
    pub crossings: Vec<Vec<Crossing>>,
    /// Whether it is on the left of each of those that it ends at, seen along that one.
    pub on_left: Vec<bool>,
}

/// A place where a member crosses another.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Crossing {
    /// How far along the member it is, as a share of its length.
    pub along: f64,
    /// The same for the other one. If only one of the two moves, one of these often stays the same.
    pub across: f64,
    /// The sine of the angle from the member to the other one. While both move, a crossing cannot
    /// change to the other direction without being gone in between. So this tells the two legs of an
    /// arch apart. Zero where a bend crosses both ways.
    pub turn: f64,
    /// How far past it the middle of the part is along the member, in lengths of the crossing. So this
    /// tells what is before a crossing from what is after it.
    pub past: f64,
    /// Whether the part reaches past it both ways. Then the other one does not go all the way through.
    pub is_round: bool,
}

/// A part of a member, between two crossings or in one of them.
#[derive(Debug, Clone, PartialEq)]
pub struct MemberPart {
    pub member: usize,
    pub outline: Outline,
    pub is_trimmed: bool,
    /// All trims of the member after this part is cut away, or brought back if it is trimmed. Those of
    /// other members do not depend on it.
    pub toggled: Vec<Trim>,
}

/// What is cut away from a member. Everything is empty if nothing is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Trimmed {
    pub regions: Vec<Outline>,
    /// The straight pieces of their edges that run through the member.
    pub edge: Vec<[Point; 2]>,
}

/// Every part of every member that something else splits, also those that are trimmed. A member that
/// overlaps nothing has none, and to be rid of it the player deletes it.
///
/// PLACEHOLDER: a member that crosses itself is not split there.
pub fn member_parts(structure: &Structure, site: &Site) -> Result<Vec<MemberPart>, PartError> {
    let bodies = whole_bodies(structure, site)?;
    let parts = (0..structure.members.len()).flat_map(|member| {
        let split = Split::new(&bodies, member);
        let trims = split.regions(&structure.trims);
        let cells = split.cells();
        let toggled: Vec<_> = (0..cells.len())
            .map(|pressed| split.toggled(&cells, pressed, &structure.trims, &trims))
            .collect();
        (cells.into_iter().zip(toggled))
            .map(|(cell, toggled)| MemberPart {
                member,
                is_trimmed: trims.iter().any(|(_, region)| cell.is_in(region)),
                outline: cell.outline,
                toggled,
            })
            .collect::<Vec<_>>()
    });
    Ok(parts.collect())
}

/// The trims of a structure after the part of a member at a place is cut away, or brought back if it
/// was trimmed. They stay as they are if the member has no part there.
pub fn toggle_trim(
    structure: &Structure,
    site: &Site,
    member: usize,
    at: Point,
) -> Result<Vec<Trim>, PartError> {
    let pressed = (member_parts(structure, site)?.into_iter())
        .find(|part| part.member == member && part.outline.contains(at));
    let Some(part) = pressed else {
        return Ok(structure.trims.clone());
    };
    let others = structure.trims.iter().filter(|trim| trim.member != member);
    Ok(others.cloned().chain(part.toggled).collect())
}

/// The pieces of each member that trimming leaves: one if nothing is cut from it, and perhaps none.
pub fn member_outlines(structure: &Structure, site: &Site) -> Result<Vec<Vec<Outline>>, PartError> {
    let members = bodies(structure, site)?
        .into_iter()
        .take(structure.members.len());
    Ok(members.map(|body| body.outlines).collect())
}

/// What is cut away from each member.
pub fn trimmed(structure: &Structure, site: &Site) -> Result<Vec<Trimmed>, PartError> {
    let count = structure.members.len();
    if structure.trims.is_empty() {
        return Ok(vec![Trimmed::default(); count]);
    }
    let whole = whole_bodies(structure, site)?;
    let away = (0..count).map(|member| {
        let Some(left) = left_of(&whole, member, &structure.trims) else {
            return Trimmed::default();
        };
        // Not the parts themselves, so that slivers between them are gone too. What is left is taken
        // out a little larger, or a hairline along its outside would count as cut away.
        let (whole, left) = (&whole[member], with_rim(&rings_of(&left), CUT));
        let regions = combine(&rings_of(&whole.outlines), &left, Combine::Without);
        let regions: Vec<Outline> = (regions.into_iter())
            .filter_map(cleaned)
            // Where a cut runs on past a corner, it takes a shred of what is beside it.
            .filter(|region| region.area() > SAME_PLACE * region.length())
            .collect();
        let edge = (regions.iter())
            .flat_map(|region| edge_inside(region, whole.rings()))
            .collect();
        Trimmed { regions, edge }
    });
    Ok(away.collect())
}

/// Leaves out what is trimmed.
pub(crate) fn trim(bodies: &mut [Part], trims: &[Trim]) {
    if trims.is_empty() {
        return;
    }
    let left: Vec<Option<Vec<Outline>>> = (0..bodies.len())
        .map(|index| left_of(bodies, index, trims))
        .collect();
    for (body, left) in bodies.iter_mut().zip(left) {
        body.outlines = left.unwrap_or(std::mem::take(&mut body.outlines));
    }
}

/// What is left of a member, or `None` if nothing is cut from it. All bodies are whole.
fn left_of(bodies: &[Part], member: usize, trims: &[Trim]) -> Option<Vec<Outline>> {
    // Most have none, and looking for what splits them takes time.
    if !(trims.iter()).any(|trim| PartId::Member(trim.member) == bodies[member].id) {
        return None;
    }
    let split = Split::new(bodies, member);
    let away = (split.regions(trims).into_iter())
        .map(|(_, region)| rings_of(&[region]))
        .reduce(|all, region| combine(&all, &region, Combine::Either))?;
    let body = &bodies[member];
    let left = combine(
        &rings_of(&body.outlines),
        &with_rim(&away, CUT),
        Combine::Without,
    );
    let left = (left.into_iter())
        .filter_map(cleaned)
        .filter(|piece| is_a_part(piece, body))
        .collect();
    Some(left)
}

/// Whether a piece of a member is more than a shred.
fn is_a_part(piece: &Outline, body: &Part) -> bool {
    is_thicker(piece, body.height_near(piece.centroid()), THINNEST)
}

/// A piece of a member with the same others all over it.
struct Cell {
    /// What it overlaps, in the order of the bodies.
    inside: Vec<PartId>,
    outline: Outline,
}

impl Cell {
    /// Whether it belongs to a region that it is either in or beside.
    fn is_in(&self, region: &Outline) -> bool {
        let region = std::slice::from_ref(region);
        let shared = combine(
            &rings_of(std::slice::from_ref(&self.outline)),
            &rings_of(region),
            Combine::Both,
        );
        let area: f64 = shared
            .into_iter()
            .map(|r| Outline::from_rings(r).area())
            .sum();
        area > self.outline.area() / 2.0
    }
}

/// A member and everything that it overlaps.
struct Split<'a> {
    member: usize,
    body: &'a Part,
    /// Each with the places where it does.
    others: Vec<(&'a Part, Vec<Outline>)>,
}

impl<'a> Split<'a> {
    fn new(bodies: &'a [Part], member: usize) -> Self {
        let body = &bodies[member];
        let others = (bodies.iter().enumerate())
            .filter(|(index, _)| *index != member)
            .map(|(_, other)| (other, body.overlaps(other)))
            .filter(|(_, places)| !places.is_empty())
            .collect();
        Self {
            member,
            body,
            others,
        }
    }

    /// Every part of the member. None if nothing splits it.
    fn cells(&self) -> Vec<Cell> {
        let cells = self.split_by(|_| true);
        if cells.len() < 2 { Vec::new() } else { cells }
    }

    /// The parts that some of the others would split the member into.
    fn split_by(&self, counts: impl Fn(PartId) -> bool) -> Vec<Cell> {
        let mut cells: Vec<Cell> = (self.body.outlines.iter())
            .map(|outline| Cell {
                inside: Vec::new(),
                outline: outline.clone(),
            })
            .collect();
        for (other, places) in self.others.iter().filter(|(other, _)| counts(other.id)) {
            let places = rings_of(places);
            let around = with_rim(&places, CUT);
            cells = (cells.into_iter())
                .flat_map(|cell| {
                    let whole = rings_of(std::slice::from_ref(&cell.outline));
                    let split = |places: &[Rings], how: Combine| -> Vec<Outline> {
                        (pieces(&whole, places, how).into_iter())
                            .filter(|piece| is_a_part(piece, self.body))
                            .collect()
                    };
                    let within = [&cell.inside[..], &[other.id]].concat();
                    let (covered, open) = (
                        split(&places, Combine::Both),
                        split(&around, Combine::Without),
                    );
                    // Slivers stay with the rest.
                    if covered.is_empty() {
                        return vec![cell];
                    }
                    if open.is_empty() {
                        return vec![Cell {
                            inside: within,
                            ..cell
                        }];
                    }
                    let covered = covered.into_iter().map(|outline| Cell {
                        inside: within.clone(),
                        outline,
                    });
                    let open = open.into_iter().map(|outline| Cell {
                        inside: cell.inside.clone(),
                        outline,
                    });
                    covered.chain(open).collect()
                })
                .collect();
        }
        cells
    }

    /// Those of some of the others whose edges a part ends at.
    fn beside(&self, cell: &Cell, counts: impl Fn(PartId) -> bool) -> Vec<PartId> {
        let ends = self.ends_of(cell);
        (self.others.iter())
            .filter(|(other, _)| counts(other.id) && !cell.inside.contains(&other.id))
            .filter(|(_, places)| places.iter().any(|place| is_end_at(&ends, place)))
            .map(|(other, _)| other.id)
            .collect()
    }

    /// The middles of the edges where a part ends inside the member. Edges of the member itself bound
    /// the places of others too.
    fn ends_of(&self, cell: &Cell) -> Vec<Point> {
        (edge_inside(&cell.outline, self.body.rings()).iter())
            .filter(|[a, b]| (*b - *a).length() > ON_THE_EDGE)
            .map(|&[a, b]| (a + b) * 0.5)
            .collect()
    }

    /// The parts with exactly these around them, in their order along the member.
    fn alike(&self, inside: &[PartId], beside: &[PartId]) -> Vec<Cell> {
        let same = |a: &[PartId], b: &[PartId]| {
            a.iter().all(|part| b.contains(part)) && b.iter().all(|part| a.contains(part))
        };
        let counts = |other: PartId| inside.contains(&other) || beside.contains(&other);
        let cells = self.split_by(counts);
        // The whole member is not a part of it.
        if cells.len() < 2 {
            return Vec::new();
        }
        let mut alike: Vec<Cell> = (cells.into_iter())
            .filter(|cell| same(&cell.inside, inside) && same(&self.beside(cell, counts), beside))
            .collect();
        alike.sort_by_cached_key(|cell| Order(self.place(cell.outline.centroid())));
        alike
    }

    /// What a part is like that overlaps and ends at these others.
    fn mark(&self, cell: &Cell, inside: &[PartId], beside: &[PartId]) -> Mark {
        let ends = self.ends_of(cell);
        let find = |id: &PartId| self.others.iter().find(|(other, _)| other.id == *id);
        let named = inside.iter().chain(beside).filter_map(find);
        let crossings = named.map(|(other, places)| {
            let mut crossings: Vec<Crossing> = (places.iter())
                .filter(|place| {
                    if cell.inside.contains(&other.id) {
                        cell.is_in(place)
                    } else {
                        is_end_at(&ends, place)
                    }
                })
                .map(|place| self.crossing(cell, other, place))
                .collect();
            crossings.sort_by(|a, b| a.along.total_cmp(&b.along));
            crossings
        });
        let middle = cell.outline.centroid();
        let on_left = beside.iter().filter_map(find).map(|(other, places)| {
            match nearest(&other.middle, middle) {
                Some(near) => near.left > 0.0,
                // A circle has no left, so what counts is whether the part is past it.
                None => (places.first())
                    .is_some_and(|place| self.place(middle) > self.place(place.centroid())),
            }
        });
        Mark {
            crossings: crossings.collect(),
            on_left: on_left.collect(),
        }
    }

    /// How this member crosses another one at a place. A circle has no direction, and is all in one
    /// place.
    fn crossing(&self, cell: &Cell, other: &Part, place: &Outline) -> Crossing {
        let at = place.centroid();
        let (own, others) = (nearest(&self.body.middle, at), nearest(&other.middle, at));
        let share = |near: &Option<Near>, line: &[(Point, f64)]| {
            let pieces = line.windows(2).map(|pair| (pair[1].0 - pair[0].0).length());
            (near.as_ref()).map_or(0.0, |near| near.along / pieces.sum::<f64>())
        };
        let turn = (own.as_ref().zip(others.as_ref()))
            .map_or(0.0, |(own, other)| own.direction.cross(other.direction));
        let (from, to) = self.range_along(&cell.outline);
        let (start, end) = self.range_along(place);
        let middle = nearest(&self.body.middle, cell.outline.centroid());
        let past = (middle.as_ref().zip(own.as_ref()))
            .map_or(0.0, |(part, own)| (part.along - own.along) / (end - start));
        // Where one of them bends, it can cross the other both ways.
        let ways = directions_in(&self.body.middle, place);
        let other_ways = directions_in(&other.middle, place);
        let is_both_ways = (ways.iter()).any(|way| {
            other_ways
                .iter()
                .any(|other| way.cross(*other) * turn <= 0.0)
        });
        let turn = if is_both_ways { 0.0 } else { turn };
        Crossing {
            along: share(&own, &self.body.middle),
            across: share(&others, &other.middle),
            turn,
            past,
            is_round: from < start - ON_THE_EDGE && to > end + ON_THE_EDGE,
        }
    }

    /// From where to where a region reaches along the member.
    fn range_along(&self, region: &Outline) -> (f64, f64) {
        (region.boundary.iter())
            .filter_map(|&point| nearest(&self.body.middle, point))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(from, to), near| {
                (from.min(near.along), to.max(near.along))
            })
    }

    /// Orders places along the member, and those at the same place across it.
    fn place(&self, point: Point) -> f64 {
        /// Shapes on a grid are never level with each other in this direction.
        const ACROSS: f64 = 0.618;
        let line = &self.body.middle;
        if let [(centre, _)] = line[..] {
            let from = point - centre;
            return from.x + ACROSS * from.y;
        }
        nearest(line, point).map_or(0.0, |near| near.along + ACROSS * near.left)
    }

    /// What to call a part when it is trimmed.
    fn name(&self, cell: &Cell) -> Option<Trim> {
        let (inside, beside) = (cell.inside.clone(), self.beside(cell, |_| true));
        let alike = self.alike(&inside, &beside);
        let nth = (alike.iter()).position(|other| cell.is_in(&other.outline))?;
        let among = (alike.iter())
            .map(|other| self.mark(other, &inside, &beside))
            .collect();
        Some(Trim {
            member: self.member,
            inside,
            beside,
            nth,
            of: alike.len(),
            among,
        })
    }

    /// The trims of this member after one of its parts is cut away or brought back. `regions` are where
    /// they are now.
    fn toggled(
        &self,
        cells: &[Cell],
        pressed: usize,
        trims: &[Trim],
        regions: &[(&Trim, Outline)],
    ) -> Vec<Trim> {
        let over: Vec<_> = (regions.iter())
            .filter(|(_, region)| cells[pressed].is_in(region))
            .collect();
        let mut toggled: Vec<Trim> = (trims.iter())
            .filter(|trim| trim.member == self.member)
            .filter(|trim| !over.iter().any(|(other, _)| other == trim))
            .cloned()
            .collect();
        let named: Vec<Trim> = if over.is_empty() {
            self.name(&cells[pressed]).into_iter().collect()
        } else {
            // They can hold more parts than the one that comes back.
            (cells.iter().enumerate())
                .filter(|(i, cell)| {
                    *i != pressed && over.iter().any(|(_, region)| cell.is_in(region))
                })
                .filter_map(|(_, cell)| self.name(cell))
                .collect()
        };
        for trim in named {
            if !toggled.contains(&trim) {
                toggled.push(trim);
            }
        }
        toggled
    }

    /// Where each of the trims of this member is, without those that wait.
    fn regions<'t>(&self, trims: &'t [Trim]) -> Vec<(&'t Trim, Outline)> {
        (trims.iter())
            .filter(|trim| trim.member == self.member)
            .filter_map(|trim| {
                let mut alike = self.alike(&trim.inside, &trim.beside);
                let now = if trim.among.is_empty() {
                    (alike.len() == trim.of && trim.nth < trim.of).then_some(trim.nth)
                } else {
                    let marks: Vec<Mark> = (alike.iter())
                        .map(|cell| self.mark(cell, &trim.inside, &trim.beside))
                        .collect();
                    counterpart(&trim.among, trim.nth, &marks)
                };
                now.map(|now| (trim, alike.swap_remove(now).outline))
            })
            .collect()
    }
}

/// Whether a part that ends at these points ends at this place.
fn is_end_at(ends: &[Point], place: &Outline) -> bool {
    (place.rings()).any(|ring| (ends.iter()).any(|&end| distance_to_ring(ring, end) < ON_THE_EDGE))
}

/// The nearest place to a point on a line.
struct Near {
    along: f64,
    direction: Point,
    /// How far left of the line the point is.
    left: f64,
}

/// `None` if the line has no length.
fn nearest(line: &[(Point, f64)], point: Point) -> Option<Near> {
    let mut start = 0.0;
    let mut best: Option<(f64, Near)> = None;
    for piece in line.windows(2) {
        let (from, along) = (piece[0].0, piece[1].0 - piece[0].0);
        let Some(direction) = along.unit() else {
            continue;
        };
        let away = point - from;
        let share = away.dot(direction).clamp(0.0, along.length());
        let distance = (away - direction * share).length();
        if (best.as_ref()).is_none_or(|(least, _)| distance < *least) {
            let near = Near {
                along: start + share,
                direction,
                left: direction.cross(away),
            };
            best = Some((distance, near));
        }
        start += along.length();
    }
    best.map(|(_, near)| near)
}

/// The directions of the pieces of a line that begin or end in a place, or of the nearest one.
fn directions_in(line: &[(Point, f64)], place: &Outline) -> Vec<Point> {
    let within: Vec<Point> = (line.windows(2))
        .filter(|pair| pair.iter().any(|(point, _)| place.contains(*point)))
        .filter_map(|pair| (pair[1].0 - pair[0].0).unit())
        .collect();
    if within.is_empty() {
        let near = nearest(line, place.centroid());
        return near.into_iter().map(|near| near.direction).collect();
    }
    within
}

impl Mark {
    /// How far apart two parts are, or `None` if they cannot be the same one.
    fn apart(&self, other: &Mark) -> Option<f64> {
        let is_alike = self.on_left == other.on_left
            && self.crossings.len() == other.crossings.len()
            && (self.crossings.iter().zip(&other.crossings)).all(|(a, b)| a.len() == b.len());
        if !is_alike {
            return None;
        }
        let pairs = (self.crossings.iter().flatten()).zip(other.crossings.iter().flatten());
        let mut most = 0.0_f64;
        for (a, b) in pairs {
            let is_clear = a.turn.abs() > ALONGSIDE && b.turn.abs() > ALONGSIDE;
            let is_opposite = a.past.abs().min(b.past.abs()) > BESIDE && a.past * b.past < 0.0;
            if a.is_round != b.is_round || is_opposite || (is_clear && a.turn * b.turn < 0.0) {
                return None;
            }
            let moved = (a.along - b.along).abs().min((a.across - b.across).abs());
            most = most.max(moved);
        }
        Some(most)
    }
}

/// Which of the parts there are now is the one that was `nth`, or `None` if that one is gone.
///
/// Parts are paired in the same order as before. As many as possible are, and as near as possible to
/// where they were. Those that are far off count for less, but never for nothing.
fn counterpart(before: &[Mark], nth: usize, now: &[Mark]) -> Option<usize> {
    /// How good the pairs are, and what `nth` is paired with.
    type Best = (f64, Option<usize>);
    let better = |a: Best, b: Best| if b.0 > a.0 { b } else { a };
    // For what is before each of those there are now, and in the end for all of them.
    let mut row: Vec<Best> = vec![(0.0, None); now.len() + 1];
    for (i, was) in before.iter().enumerate() {
        let mut next = vec![row[0]];
        for (j, is) in now.iter().enumerate() {
            let mut best = better(row[j + 1], next[j]);
            if let Some(apart) = was.apart(is) {
                let (good, found) = row[j];
                let found = if i == nth { Some(j) } else { found };
                best = better(best, (good + NEAR / (NEAR + apart), found));
            }
            next.push(best);
        }
        row = next;
    }
    row[now.len()].1
}

/// A number to sort by.
#[derive(PartialEq)]
struct Order(f64);

impl Eq for Order {}

impl PartialOrd for Order {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Order {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.total_cmp(&other.0)
    }
}

type Rings = Vec<Vec<Point>>;

fn rings_of(outlines: &[Outline]) -> Vec<Rings> {
    (outlines.iter())
        .map(|outline| outline.rings().map(<[Point]>::to_vec).collect())
        .collect()
}

fn pieces(a: &[Rings], b: &[Rings], how: Combine) -> Vec<Outline> {
    combine(a, b, how)
        .into_iter()
        .map(Outline::from_rings)
        .collect()
}

/// A shape without spikes, or `None` if it was nothing else.
fn cleaned(rings: Rings) -> Option<Outline> {
    let mut rings: Rings = rings.into_iter().map(without_spikes).collect();
    let boundary = rings.remove(0);
    rings.retain(|ring| ring.len() > 2);
    (boundary.len() > 2).then_some(Outline {
        boundary,
        holes: rings,
    })
}

/// Takes out places where an edge goes out and straight back. They are left between two parts that
/// were cut away side by side, and along edges that round differently before and after a cut.
fn without_spikes(mut ring: Vec<Point>) -> Vec<Point> {
    let is_tip = |ring: &[Point], i: usize| {
        let count = ring.len();
        let (before, tip, after) = (
            ring[(i + count - 1) % count],
            ring[i],
            ring[(i + 1) % count],
        );
        let (out, back) = (tip - before, after - tip);
        // The shorter side lies along the longer one.
        let gap = if out.length() < back.length() {
            distance_to_ring(&[tip, after], before)
        } else {
            distance_to_ring(&[before, tip], after)
        };
        out.length() < SAME_PLACE || (out.dot(back) < 0.0 && gap < SAME_PLACE)
    };
    // Taking out one can bare another, so it takes as many rounds as there are.
    while let Some(tip) = (0..ring.len()).find(|&i| is_tip(&ring, i)) {
        ring.remove(tip);
    }
    ring
}

#[cfg(test)]
mod tests {
    use PartId::{Anchor as Ground, Member as Beam};

    use super::*;
    use crate::{
        Anchor, CurveType, MaterialId, Member, Placement, Station, joints, structure_cost,
    };

    fn at(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    fn shape(curve: CurveType, height: f64, points: &[(f64, f64)]) -> Member {
        let station = |&(x, y): &(f64, f64)| Station {
            position: at(x, y),
            height,
        };
        Member {
            road: false,
            placement: Placement::default(),
            material: MaterialId::Steel,
            curve,
            stations: points.iter().map(station).collect(),
        }
    }

    fn straight(points: &[(f64, f64)]) -> Member {
        shape(CurveType::Straight, 1.0, points)
    }

    /// A level beam from 0 to 10 m, 1 m high.
    fn beam() -> Member {
        straight(&[(0.0, 0.0), (10.0, 0.0)])
    }

    /// An upright one, 1 m wide.
    fn post(x: f64) -> Member {
        straight(&[(x, -5.0), (x, 5.0)])
    }

    fn press(structure: &mut Structure, member: usize, (x, y): (f64, f64)) {
        structure.trims = toggle_trim(structure, &Site::default(), member, at(x, y)).unwrap();
    }

    fn parts_of(structure: &Structure, member: usize) -> Vec<(f64, bool)> {
        let mut parts: Vec<MemberPart> = member_parts(structure, &Site::default()).unwrap();
        parts.retain(|part| part.member == member);
        parts.sort_by(|a, b| a.outline.centroid().x.total_cmp(&b.outline.centroid().x));
        (parts.iter())
            .map(|part| (part.outline.area(), part.is_trimmed))
            .collect()
    }

    fn assert_parts(structure: &Structure, member: usize, expected: &[(f64, bool)]) {
        let parts = parts_of(structure, member);
        let is_same = parts.len() == expected.len()
            && (parts.iter().zip(expected)).all(|(a, b)| (a.0 - b.0).abs() < 1e-6 && a.1 == b.1);
        assert!(is_same, "{parts:?} are not {expected:?}");
    }

    /// The area of all that is left of a member, after checking that nothing is counted twice.
    fn left(structure: &Structure, member: usize) -> f64 {
        let site = Site::default();
        let whole = structure.members[member].area().unwrap();
        let away: f64 = (trimmed(structure, &site).unwrap()[member].regions.iter())
            .map(Outline::area)
            .sum();
        let left: f64 = (member_outlines(structure, &site).unwrap()[member].iter())
            .map(Outline::area)
            .sum();
        assert!((whole - away - left).abs() < 1e-6, "{whole} {away} {left}");
        left
    }

    #[test]
    fn members_split_each_other_where_they_cross() {
        let structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        let areas = [2.5, 1.0, 4.0, 1.0, 1.5].map(|area| (area, false));
        assert_parts(&structure, 0, &areas);
        assert_eq!(parts_of(&structure, 1).len(), 3);
        // One that nothing crosses, or that only touches another, has no parts.
        let apart = vec![beam(), straight(&[(0.0, 1.0), (10.0, 1.0)])];
        assert_eq!(parts_of(&Structure::from(apart), 0), []);
    }

    #[test]
    fn the_ground_splits_members_too() {
        let site = Site {
            anchors: vec![Anchor {
                body: straight(&[(-5.0, 0.0), (2.0, 0.0)]),
                goes_on: None,
            }],
            ..Site::default()
        };
        let mut structure = Structure::from(vec![beam()]);
        assert_eq!(member_parts(&structure, &site).unwrap().len(), 2);
        structure.trims = toggle_trim(&structure, &site, 0, at(1.0, 0.0)).unwrap();
        assert_eq!(structure.trims[0].inside, [Ground(0)]);
        assert!((trimmed(&structure, &site).unwrap()[0].regions[0].area() - 2.0).abs() < 1e-6);
        assert!(joints(&structure, &site).unwrap().is_empty());
    }

    #[test]
    fn pressing_a_part_again_brings_it_back() {
        let mut structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        press(&mut structure, 0, (9.0, 0.0));
        press(&mut structure, 0, (5.0, 0.2));
        let parts = [2.5, 1.0, 4.0, 1.0, 1.5].map(|area| (area, area == 4.0 || area == 1.5));
        assert_parts(&structure, 0, &parts);
        assert!((left(&structure, 0) - 4.5).abs() < 1e-6);
        assert!((left(&structure, 1) - 10.0).abs() < 1e-9);
        press(&mut structure, 0, (9.5, 0.0));
        assert!((left(&structure, 0) - 6.0).abs() < 1e-6);
        press(&mut structure, 0, (5.0, 0.0));
        assert_eq!(structure.trims, []);
        // Beside the member, and one that does not exist.
        press(&mut structure, 0, (5.0, 3.0));
        press(&mut structure, 7, (5.0, 0.0));
        assert_eq!(structure.trims, []);
    }

    #[test]
    fn what_is_trimmed_has_no_joints_and_no_price() {
        let site = Site::default();
        let mut structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        let price = MaterialId::Steel.properties().cost_per_volume;
        let volume = |structure: &Structure| {
            let joints = joints(structure, &site).unwrap();
            let joints: f64 = joints
                .iter()
                .map(|joint| joint.cost(1.0, &site.supply))
                .sum();
            (structure_cost(structure, &site, 1.0).unwrap() - joints) / price
        };
        assert!((volume(&structure) - 28.0).abs() < 1e-6);
        press(&mut structure, 0, (9.0, 0.0));
        assert_eq!(joints(&structure, &site).unwrap().len(), 2);
        assert!((volume(&structure) - 26.5).abs() < 1e-6);
        // The place they share now belongs to the post alone.
        press(&mut structure, 0, (8.0, 0.0));
        let found = joints(&structure, &site).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].between, [Beam(0), Beam(1)]);
        assert!((volume(&structure) - 26.5).abs() < 1e-6);
    }

    #[test]
    fn a_member_can_be_trimmed_away_entirely() {
        let mut structure = Structure::from(vec![beam(), post(3.0)]);
        for x in [1.0, 3.0, 6.0] {
            press(&mut structure, 0, (x, 0.0));
        }
        assert_eq!(left(&structure, 0), 0.0);
        assert!(joints(&structure, &Site::default()).unwrap().is_empty());
        // It can still be brought back.
        press(&mut structure, 0, (6.0, 0.0));
        assert!((left(&structure, 0) - 6.5).abs() < 1e-6);
    }

    #[test]
    fn parts_trimmed_side_by_side_leave_no_slivers() {
        let slanted = |x: f64| straight(&[(x - 4.0, -5.0), (x + 3.0, 5.1)]);
        let members = vec![beam(), slanted(3.0), slanted(3.7), slanted(7.0)];
        let mut structure = Structure::from(members);
        let parts = member_parts(&structure, &Site::default()).unwrap();
        for part in parts.iter().filter(|part| part.member == 0) {
            let Point { x, y } = part.outline.centroid();
            if x > 1.5 && x < 8.0 {
                press(&mut structure, 0, (x, y));
            }
        }
        assert!(structure.trims.len() == 5, "{:?}", structure.trims);
        left(&structure, 0);
        let body = &crate::joint::bodies(&structure, &Site::default()).unwrap()[0];
        for outline in &body.outlines {
            assert!(outline.boundary.len() < 9, "{outline:?}");
            assert!(outline.holes.is_empty());
        }
    }

    #[test]
    fn a_spike_is_taken_out_wherever_the_ring_starts() {
        let gap = SAME_PLACE / 10.0;
        let mut ring = vec![
            at(0.0, 0.0),
            at(2.0, 0.0),
            at(2.0, 1.0),
            at(1.0 + gap, 1.0),
            at(1.0 + gap, 2.0),
            at(1.0, 3.0),
            at(1.0, 2.0),
            at(1.0, 1.0),
            at(0.0, 1.0),
        ];
        for _ in 0..ring.len() {
            ring.rotate_left(1);
            let cleaned = without_spikes(ring.clone());
            assert_eq!(cleaned.len(), 5, "{cleaned:?}");
            assert!(cleaned.iter().all(|p| p.y < 1.5));
        }
        assert!(without_spikes(vec![at(0.0, 0.0), at(1.0, 0.0), at(0.0, gap)]).len() < 3);
        // Its two sides can end far apart.
        let mut ring = vec![
            at(0.0, 0.0),
            at(2.0, 0.0),
            at(2.0, 1.0),
            at(-3.0, 1.0 + gap),
            at(0.0, 1.0),
        ];
        for _ in 0..ring.len() {
            ring.rotate_left(1);
            let cleaned = without_spikes(ring.clone());
            assert_eq!(cleaned.len(), 4, "{cleaned:?}");
            assert!(cleaned.iter().all(|p| p.x >= 0.0));
        }
    }

    #[test]
    fn a_trim_follows_when_members_move() {
        let mut structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        press(&mut structure, 0, (9.5, 0.0));
        // The part gets longer and shorter, even past where it was pressed, and moves off.
        for (x, y, stub) in [(5.0, 0.0, 4.5), (9.0, 0.0, 0.5), (8.0, 2.0, 1.5)] {
            structure.members[2] = post(x);
            structure.members[0] = straight(&[(0.0, y), (10.0, y)]);
            assert!((left(&structure, 0) - (10.0 - stub)).abs() < 1e-6, "{x}");
        }
        // One that is new elsewhere changes nothing.
        structure.members.push(post(1.0));
        assert!((left(&structure, 0) - 8.5).abs() < 1e-6);
    }

    #[test]
    fn a_trim_waits_while_its_part_is_gone() {
        let mut structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        press(&mut structure, 0, (9.0, 0.0));
        // The beam ends in the post, passes it by, or the post is no longer there.
        let shorter = straight(&[(0.0, 0.0), (8.0, 0.0)]);
        let above = straight(&[(0.0, 9.0), (10.0, 9.0)]);
        for members in [
            vec![shorter.clone(), post(3.0), post(8.0)],
            vec![above, post(3.0), post(8.0)],
            vec![beam(), post(3.0)],
        ] {
            let moved = Structure {
                members,
                trims: structure.trims.clone(),
                ..Structure::default()
            };
            assert!((left(&moved, 0) - moved.members[0].area().unwrap()).abs() < 1e-9);
        }
        assert!((left(&structure, 0) - 8.5).abs() < 1e-6);
        // What was the place of a crossing is now all of the beam.
        structure.trims.clear();
        press(&mut structure, 0, (8.0, 0.0));
        structure.members[2] = shape(CurveType::Straight, 30.0, &[(8.0, -5.0), (8.0, 5.0)]);
        assert!((left(&structure, 0) - 10.0).abs() < 1e-9);
    }

    /// An arch over 20 m that runs into a beam 1 m high and longer than that. Its ends stick out below.
    fn arch_through_a_beam(ends: [f64; 2]) -> Structure {
        let arch = shape(
            CurveType::Smooth,
            1.0,
            &[(0.0, ends[0]), (10.0, 5.0), (20.0, ends[1])],
        );
        Structure::from(vec![straight(&[(-5.0, 0.0), (25.0, 0.0)]), arch])
    }

    /// How far below the beam the arch reaches on the left and on the right.
    fn sticks_out(structure: &Structure) -> [f64; 2] {
        let arch = member_outlines(structure, &Site::default())
            .unwrap()
            .remove(1);
        let points: Vec<Point> = (arch.iter())
            .flat_map(|outline| outline.boundary.clone())
            .collect();
        [true, false].map(|on_left| {
            (points.iter().filter(|p| (p.x < 10.0) == on_left))
                .map(|p| -0.5 - p.y)
                .fold(0.0, f64::max)
        })
    }

    #[test]
    fn the_corners_of_an_arch_below_a_beam_stay_cut_off_while_either_moves() {
        let mut structure = arch_through_a_beam([-0.5, -0.5]);
        assert!(sticks_out(&structure).iter().all(|&depth| depth > 0.1));
        for x in [0.3, 19.7] {
            press(&mut structure, 1, (x, -0.6));
        }
        assert_eq!(structure.trims.len(), 2);
        let assert_cut = |structure: &Structure| {
            let depths = sticks_out(structure);
            assert!(depths.iter().all(|&depth| depth < 1e-6), "{depths:?}");
            // It is still joined to the beam on both sides.
            assert_eq!(joints(structure, &Site::default()).unwrap().len(), 2);
        };
        assert_cut(&structure);
        for y in [-0.2, 0.3, 1.0, 2.0] {
            let mut moved = structure.clone();
            moved.members[0] = straight(&[(-5.0, y), (25.0, y)]);
            // The beam is higher or lower, and so is where the arch now ends.
            let bottom = (member_outlines(&moved, &Site::default()).unwrap()[1].iter())
                .map(|outline| outline.bounds().0.y)
                .fold(f64::INFINITY, f64::min);
            assert!((bottom - (y - 0.5)).abs() < 1e-6, "{bottom}");
        }
        for (station, by) in [(0, -2.0), (0, 1.0), (1, -1.0), (1, 4.0), (2, 2.0)] {
            let mut moved = structure.clone();
            let along = if station == 1 {
                at(0.0, by)
            } else {
                at(by, 0.0)
            };
            let place = &mut moved.members[1].stations[station].position;
            *place = *place + along;
            assert_cut(&moved);
        }
    }

    #[test]
    fn a_cut_stays_when_the_one_at_the_other_end_loses_its_place() {
        let whole = arch_through_a_beam([-1.0, -1.0]);
        for (corner, is_left) in [((0.2, -0.9), true), ((19.8, -0.9), false)] {
            let mut structure = whole.clone();
            press(&mut structure, 1, corner);
            assert_eq!(structure.trims.len(), 1);
            let cut = |ends: [f64; 2]| {
                let trims = structure.trims.clone();
                let moved = Structure {
                    trims,
                    ..arch_through_a_beam(ends)
                };
                !trimmed(&moved, &Site::default()).unwrap()[1]
                    .regions
                    .is_empty()
            };
            // Either end moves up until it no longer sticks out, and back. That of the cut waits.
            assert!(cut([-1.0, -1.0]));
            assert_eq!(cut([0.4, -1.0]), !is_left);
            assert_eq!(cut([-1.0, 0.4]), is_left);
            assert!(!cut([0.4, 0.4]));
        }
    }

    #[test]
    fn a_cut_stays_at_its_crossing_when_others_like_it_come_and_go() {
        // A wave with crests above the beam. Its three troughs are below it, or are drawn up out of it.
        let wave = |troughs: [f64; 3]| {
            let mut points = vec![(0.0, 3.0)];
            for (x, y) in [5.0, 15.0, 25.0].into_iter().zip(troughs) {
                points.extend([(x, y), (x + 5.0, 3.0)]);
            }
            let level = straight(&[(-5.0, 0.0), (35.0, 0.0)]);
            Structure::from(vec![level, straight(&points)])
        };
        let (low, high) = (-3.0, 1.5);
        for (cut, x) in [5.0, 15.0, 25.0].into_iter().enumerate() {
            let mut structure = wave([low; 3]);
            press(&mut structure, 1, (x, -2.5));
            assert_eq!(structure.trims.len(), 1);
            for up in 0..8 {
                let is_up = [0, 1, 2].map(|i| up >> i & 1 == 1);
                let mut moved = wave(is_up.map(|is_up| if is_up { high } else { low }));
                moved.trims.clone_from(&structure.trims);
                let regions = trimmed(&moved, &Site::default()).unwrap().remove(1).regions;
                let found: Vec<f64> = regions.iter().map(|r| r.centroid().x).collect();
                let is_right = match found[..] {
                    [] => is_up[cut],
                    [at] => !is_up[cut] && (at - x).abs() < 1.0,
                    _ => false,
                };
                assert!(is_right, "{x} with {is_up:?} is at {found:?}");
            }
        }
    }

    /// The middles of what is cut from a member, after the others have changed.
    fn cut_places(structure: &Structure, member: usize, members: Vec<Member>) -> Vec<Point> {
        let changed = Structure {
            members,
            ..structure.clone()
        };
        let regions = trimmed(&changed, &Site::default()).unwrap().remove(member);
        regions.regions.iter().map(Outline::centroid).collect()
    }

    #[test]
    fn a_cut_does_not_jump_when_one_crossing_goes_and_another_comes() {
        // A beam that slides from one leg of an arch to the other.
        let arch = |left: f64, right: f64| {
            shape(
                CurveType::Smooth,
                1.0,
                &[(0.0, left), (10.0, 5.0), (20.0, right)],
            )
        };
        let level = |from: f64, to: f64| straight(&[(from, 0.0), (to, 0.0)]);
        let mut structure = Structure::from(vec![level(-5.0, 14.0), arch(-1.0, -1.0)]);
        press(&mut structure, 1, (0.2, -0.9));
        for by in [6.0, 8.0] {
            let members = vec![level(-5.0 + by, 14.0 + by), arch(-1.0, -1.0)];
            assert_eq!(cut_places(&structure, 1, members), []);
        }
        // The legs swap which of them sticks out.
        let mut structure = Structure::from(vec![level(-5.0, 25.0), arch(-1.0, 0.4)]);
        press(&mut structure, 1, (0.2, -0.9));
        assert_eq!(structure.trims.len(), 1);
        let members = vec![level(-5.0, 25.0), arch(0.4, -1.0)];
        assert_eq!(cut_places(&structure, 1, members), []);
        // A beam that slides along a wave.
        let points = [0.0, 5.0, 10.0, 15.0, 20.0, 25.0, 30.0];
        let points = points.map(|x| (x, if x % 10.0 == 0.0 { 3.0 } else { -3.0 }));
        let mut structure = Structure::from(vec![level(0.0, 20.0), straight(&points)]);
        press(&mut structure, 1, (15.0, -2.5));
        for by in [0.0, 4.0, 6.0, 8.0] {
            let members = vec![level(by, 20.0 + by), straight(&points)];
            let places = cut_places(&structure, 1, members);
            assert!(
                places.len() == 1 && (places[0].x - 15.0).abs() < 1.0,
                "{by}: {places:?}"
            );
        }
    }

    #[test]
    fn a_cut_overlap_stays_with_the_leg_that_it_was_made_at() {
        let arch = |by: f64| straight(&[(4.0 + by, -4.0), (8.0 + by, 4.0), (12.0 + by, -4.0)]);
        let level = || straight(&[(0.0, 0.0), (20.0, 0.0)]);
        for (x, by, expected) in [
            (6.0, 3.0, Some(9.0)),
            (6.0, 11.0, Some(17.0)),
            (10.0, 3.0, Some(13.0)),
            (10.0, 11.0, None),
        ] {
            let mut structure = Structure::from(vec![level(), arch(0.0)]);
            press(&mut structure, 0, (x, 0.0));
            assert_eq!(structure.trims.len(), 1);
            let places = cut_places(&structure, 0, vec![level(), arch(by)]);
            assert_eq!(
                places.first().map(|at| at.x.round()),
                expected,
                "{x} by {by}"
            );
            assert!(places.len() < 2);
        }
    }

    #[test]
    fn a_cut_follows_however_far_its_crossing_moves() {
        // Along both members at once.
        let moved = |x: f64, y: f64| straight(&[(3.0 + x, y - 5.0), (3.0 + x, y + 5.0)]);
        let mut structure = Structure::from(vec![beam(), moved(0.0, 0.0)]);
        press(&mut structure, 0, (1.0, 0.0));
        for (x, y) in [(3.0, 3.0), (5.0, -4.0), (-1.0, 4.0)] {
            let places = cut_places(&structure, 0, vec![beam(), moved(x, y)]);
            assert!(places.len() == 1 && places[0].x < 3.0 + x, "{places:?}");
        }
        // An arch that sinks until the beam runs through its top.
        let arch = |x: f64, y: f64| {
            let points = [
                (0.75 + x, y - 1.75),
                (10.0 + x, y + 4.75),
                (19.0 + x, y - 1.75),
            ];
            shape(CurveType::Smooth, 1.0, &points)
        };
        let level = || straight(&[(0.25, 0.5), (20.5, 0.25)]);
        let mut structure = Structure::from(vec![level(), arch(0.0, 0.0)]);
        press(&mut structure, 0, (19.5, 0.3));
        assert_eq!(structure.trims.len(), 1);
        let places = cut_places(&structure, 0, vec![level(), arch(3.75, -4.0)]);
        assert!(places.iter().all(|at| at.x > 14.0), "{places:?}");
    }

    #[test]
    fn a_cut_at_the_end_of_a_beam_stays_there_when_the_beam_reaches_the_top_of_an_arch() {
        let points = [(2.25, 0.5), (10.0, 3.75), (17.5, -0.75)];
        let arch = || shape(CurveType::Smooth, 1.0, &points);
        let level = |x: f64, y: f64| straight(&[(x - 4.0, y - 0.25), (x + 18.5, y + 0.5)]);
        let mut structure = Structure::from(vec![level(0.0, 0.0), arch()]);
        press(&mut structure, 0, (17.9, 0.5));
        assert_eq!(structure.trims.len(), 1);
        let places = cut_places(&structure, 0, vec![level(-3.0, 3.0), arch()]);
        assert!(places.len() == 1 && places[0].x > 13.0, "{places:?}");
    }

    #[test]
    fn a_cut_waits_while_what_it_ends_at_does_not_go_through() {
        for (x, cut) in [(3.0, 8.0), (7.0, 2.0), (5.0, 8.0), (5.0, 2.0)] {
            let mut structure = Structure::from(vec![beam(), post(x)]);
            press(&mut structure, 0, (cut, 0.0));
            for top in [0.25, 0.0, -0.3] {
                let ending = straight(&[(x, -5.0), (x, top)]);
                assert_eq!(cut_places(&structure, 0, vec![beam(), ending]), []);
            }
        }
        // An arch that sinks until only its top is in the beam.
        let arch = |y: f64| {
            let points = [(2.0, y - 5.0), (10.0, y + 3.0), (18.0, y - 5.0)];
            shape(CurveType::Smooth, 1.0, &points)
        };
        let level = || straight(&[(-5.0, 0.0), (25.0, 0.0)]);
        for x in [-3.0, 23.0] {
            let mut structure = Structure::from(vec![level(), arch(0.0)]);
            press(&mut structure, 0, (x, 0.0));
            assert_eq!(structure.trims.len(), 1);
            assert_eq!(cut_places(&structure, 0, vec![level(), arch(-3.4)]), []);
        }
    }

    #[test]
    fn a_cut_where_a_member_bends_follows() {
        let arch = |left: f64| straight(&[(left, -4.0), (8.0, 4.0), (12.0, -4.0)]);
        let level = |right: f64| straight(&[(0.0, 3.9), (16.0, right)]);
        let mut structure = Structure::from(vec![level(3.9), arch(4.0)]);
        press(&mut structure, 0, (8.0, 3.9));
        assert_eq!(structure.trims.len(), 1);
        for (right, left) in [(3.8, 4.0), (4.0, 4.0), (3.9, 4.25), (3.9, 3.75)] {
            let members = vec![level(right), arch(left)];
            assert_eq!(
                cut_places(&structure, 0, members).len(),
                1,
                "{right} {left}"
            );
        }
    }

    #[test]
    fn a_member_that_is_turned_round_does_not_move_a_cut_to_its_other_side() {
        let turned = straight(&[(8.0, 5.0), (8.0, -5.0)]);
        let mut structure = Structure::from(vec![beam(), post(8.0)]);
        press(&mut structure, 0, (9.0, 0.0));
        for end in [8.0, 10.0] {
            let shorter = straight(&[(0.0, 0.0), (end, 0.0)]);
            let places = cut_places(&structure, 0, vec![shorter, turned.clone()]);
            assert!(places.iter().all(|at| at.x > 8.0), "{places:?}");
        }
    }

    #[test]
    fn a_cut_beside_a_circle_stays_on_its_side() {
        let circle = |x: f64| shape(CurveType::Circle, 2.0, &[(x, 0.0)]);
        for (x, is_right) in [(1.0, false), (9.0, true)] {
            let mut structure = Structure::from(vec![beam(), circle(4.0)]);
            press(&mut structure, 0, (x, 0.0));
            for to in [2.0, 4.0, 8.0] {
                let places = cut_places(&structure, 0, vec![beam(), circle(to)]);
                assert!(
                    places.len() == 1 && (places[0].x > to) == is_right,
                    "{places:?}"
                );
            }
            // Off the end, on the side that was cut or on the other one.
            assert_eq!(
                cut_places(&structure, 0, vec![beam(), circle(0.0)]).len(),
                usize::from(is_right)
            );
            assert_eq!(
                cut_places(&structure, 0, vec![beam(), circle(10.0)]).len(),
                usize::from(!is_right)
            );
        }
    }

    #[test]
    fn shreds_between_the_steps_of_curves_are_not_parts() {
        // Two arches that run along each other for a while.
        let arch = |from: f64, y: f64| {
            let points = [(from, y), (10.0, 5.0), (20.0 - from, y)];
            shape(CurveType::Smooth, 1.0, &points)
        };
        let structure = Structure::from(vec![arch(0.0, 0.0), arch(2.0, 1.8)]);
        assert_eq!(parts_of(&structure, 0).len(), 3);
    }

    #[test]
    fn a_trim_from_before_marks_were_kept_still_works() {
        let mut structure = Structure::from(vec![beam(), post(3.0), post(8.0)]);
        structure.trims = vec![Trim {
            member: 0,
            inside: vec![],
            beside: vec![Beam(2)],
            nth: 1,
            of: 2,
            among: vec![],
        }];
        assert!((left(&structure, 0) - 8.5).abs() < 1e-6);
        structure.members[0] = straight(&[(0.0, 0.0), (8.0, 0.0)]);
        assert!((left(&structure, 0) - 8.0).abs() < 1e-6);
    }

    #[test]
    fn a_new_member_through_a_trimmed_part_leaves_it_trimmed() {
        let mut structure = Structure::from(vec![beam(), post(2.0)]);
        press(&mut structure, 0, (6.0, 0.0));
        structure.members.push(post(6.0));
        let parts = |back: Option<f64>| {
            [1.5, 1.0, 3.0, 1.1, 3.5].map(|area| {
                let trimmed = area > 1.0 && area != 1.5 && Some(area) != back;
                (if area == 1.1 { 1.0 } else { area }, trimmed)
            })
        };
        assert_parts(&structure, 0, &parts(None));
        assert_eq!(joints(&structure, &Site::default()).unwrap().len(), 1);
        // Now it can come back bit by bit.
        press(&mut structure, 0, (8.0, 0.0));
        assert_parts(&structure, 0, &parts(Some(3.5)));
    }

    #[test]
    fn parts_on_either_side_of_a_member_along_it_are_told_apart() {
        // A slender one inside a deep one, longer at one end.
        let deep = shape(CurveType::Straight, 2.0, &[(0.0, 0.0), (10.0, 0.0)]);
        let slender = shape(CurveType::Straight, 0.5, &[(-1.0, 0.0), (12.0, 0.0)]);
        for y in [0.6, -0.6] {
            let mut structure = Structure::from(vec![deep.clone(), slender.clone()]);
            press(&mut structure, 0, (5.0, y));
            let regions = &trimmed(&structure, &Site::default()).unwrap()[0].regions;
            assert_eq!(regions.len(), 1);
            assert!(regions[0].centroid().y * y > 0.0);
        }
        // Halves of a circle, cut at a slant of one in one.
        let circle = shape(CurveType::Circle, 4.0, &[(0.0, 0.0)]);
        let brace = shape(CurveType::Straight, 0.5, &[(-5.0, -5.0), (5.0, 5.0)]);
        for side in [1.0, -1.0] {
            let mut structure = Structure::from(vec![circle.clone(), brace.clone()]);
            press(&mut structure, 0, (-side, side));
            let regions = &trimmed(&structure, &Site::default()).unwrap()[0].regions;
            assert!(regions[0].contains(at(-side, side)) && regions.len() == 1);
        }
    }

    #[test]
    fn edges_of_what_is_cut_away_run_through_the_member() {
        let mut structure = Structure::from(vec![beam(), post(3.0)]);
        press(&mut structure, 0, (6.0, 0.0));
        let trimmed = trimmed(&structure, &Site::default()).unwrap();
        let length: f64 = (trimmed[0].edge.iter())
            .map(|&[a, b]| (b - a).length())
            .sum();
        assert!((length - 1.0).abs() < 1e-6);
        assert!((trimmed[0].edge.iter().flatten()).all(|p| (p.x - 3.5).abs() < 1e-6));
        assert_eq!(trimmed[1], Trimmed::default());
    }

    #[test]
    fn what_is_cut_away_does_not_reach_along_what_is_left() {
        // Sizes that round to different steps before and after a cut.
        for (from, to, x) in [(-3.0, 15.0, 6.0), (-2.0, 13.0, 5.0), (-3.7, 11.1, 4.1)] {
            let level = straight(&[(from, 0.0), (to, 0.0)]);
            let mut structure = Structure::from(vec![level, post(x)]);
            press(&mut structure, 0, (x + 2.0, 0.1));
            let regions = &trimmed(&structure, &Site::default()).unwrap()[0].regions;
            assert_eq!(regions.len(), 1);
            let left = regions[0].bounds().0.x;
            assert!((left - (x + 0.5)).abs() < 1e-6, "{left}");
        }
    }
}
