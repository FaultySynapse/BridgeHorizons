//! The parts that members split each other into, and which of them the player has cut away.
//!
//! Members are split by the whole shapes of what they overlap, also where those are trimmed. So
//! trimming one part never changes what the others are.

use serde::{Deserialize, Serialize};

use crate::geometry::{Combine, combine, distance_to_ring, with_rim};
use crate::joint::{ON_THE_EDGE, Part, PartError, PartId, bodies, edge_inside, whole_bodies};
use crate::{Outline, Point, Site, Structure};

/// How far cuts reach past what they cut around, in metres. Far more than rounding, and little enough
/// that what ends there still counts as [`ON_THE_EDGE`].
const CUT: f64 = 1e-7;
/// Corners of an edge closer than this are one. Two cuts side by side leave less between them.
const SAME_PLACE: f64 = 5.0 * CUT;

/// A part of a member that the player has cut away. It is known by what is around it and not by
/// where it is, so it follows when members move.
///
/// It splits the member only by the others it names. So it stays whole where something new crosses
/// it. It waits, without effect, while the member does not have as many such parts as when it was
/// cut.
///
/// PLACEHOLDER: whether it should follow in this way is open (#165).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Trim {
    pub member: usize,
    /// What it overlaps.
    pub inside: Vec<PartId>,
    /// What it ends at.
    pub beside: Vec<PartId>,
    /// Which one it is of all parts that these are true for, along the member, from zero.
    pub nth: usize,
    /// How many of those there are.
    pub of: usize,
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
        .filter(|piece| body.is_substantial(piece))
        .collect();
    Some(left)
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
    others: Vec<(PartId, Vec<Outline>)>,
}

impl<'a> Split<'a> {
    fn new(bodies: &'a [Part], member: usize) -> Self {
        let body = &bodies[member];
        let others = (bodies.iter().enumerate())
            .filter(|(index, _)| *index != member)
            .map(|(_, other)| (other.id, body.overlaps(other)))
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
        for (other, places) in self.others.iter().filter(|(other, _)| counts(*other)) {
            let places = rings_of(places);
            let around = with_rim(&places, CUT);
            cells = (cells.into_iter())
                .flat_map(|cell| {
                    let whole = rings_of(std::slice::from_ref(&cell.outline));
                    let split = |places: &[Rings], how: Combine| -> Vec<Outline> {
                        (pieces(&whole, places, how).into_iter())
                            .filter(|piece| self.body.is_substantial(piece))
                            .collect()
                    };
                    let within = [&cell.inside[..], &[*other]].concat();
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
        // Edges of the member itself bound the places of others too.
        let middles: Vec<Point> = (edge_inside(&cell.outline, self.body.rings()).iter())
            .filter(|[a, b]| (*b - *a).length() > ON_THE_EDGE)
            .map(|&[a, b]| (a + b) * 0.5)
            .collect();
        let ends_at = |places: &[Outline]| {
            let mut rings = places.iter().flat_map(Outline::rings);
            rings.any(|ring| {
                (middles.iter()).any(|&middle| distance_to_ring(ring, middle) < ON_THE_EDGE)
            })
        };
        (self.others.iter())
            .filter(|(other, _)| counts(*other) && !cell.inside.contains(other))
            .filter(|(_, places)| ends_at(places))
            .map(|(other, _)| *other)
            .collect()
    }

    /// The parts with exactly these around them, in their order along the member.
    fn alike(&self, inside: &[PartId], beside: &[PartId]) -> Vec<Outline> {
        let same = |a: &[PartId], b: &[PartId]| {
            a.iter().all(|part| b.contains(part)) && b.iter().all(|part| a.contains(part))
        };
        let counts = |other: PartId| inside.contains(&other) || beside.contains(&other);
        let cells = self.split_by(counts);
        // The whole member is not a part of it.
        if cells.len() < 2 {
            return Vec::new();
        }
        let mut alike: Vec<Outline> = (cells.into_iter())
            .filter(|cell| same(&cell.inside, inside) && same(&self.beside(cell, counts), beside))
            .map(|cell| cell.outline)
            .collect();
        alike.sort_by_cached_key(|outline| Order(self.place(outline.centroid())));
        alike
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
        let mut start = 0.0;
        let mut best = (f64::INFINITY, 0.0);
        for piece in line.windows(2) {
            let (from, along) = (piece[0].0, piece[1].0 - piece[0].0);
            let Some(direction) = along.unit() else {
                continue;
            };
            let away = point - from;
            let share = away.dot(direction).clamp(0.0, along.length());
            let distance = (away - direction * share).length();
            if distance < best.0 {
                let left = direction.cross(away);
                best = (distance, start + share + ACROSS * left);
            }
            start += along.length();
        }
        best.1
    }

    /// What to call a part when it is trimmed.
    fn name(&self, cell: &Cell) -> Option<Trim> {
        let (inside, beside) = (cell.inside.clone(), self.beside(cell, |_| true));
        let alike = self.alike(&inside, &beside);
        let nth = alike.iter().position(|region| cell.is_in(region))?;
        Some(Trim {
            member: self.member,
            inside,
            beside,
            nth,
            of: alike.len(),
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
                (alike.len() == trim.of && trim.nth < trim.of)
                    .then(|| (trim, alike.swap_remove(trim.nth)))
            })
            .collect()
    }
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
        Anchor, CurveType, JointType, MaterialId, Member, Placement, Station, joints,
        structure_cost,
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
            }],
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
            let joints = joints(structure, &site).unwrap().len() as f64;
            (structure_cost(structure, &site, 1.0).unwrap() - joints * JointType::Merged.cost())
                / price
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
