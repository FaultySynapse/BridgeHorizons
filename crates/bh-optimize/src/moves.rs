//! Small changes to a design, each of which a player could make too.

use bh_model::{
    CurveType, MaterialId, Member, PartId, Placement, Point, Station, Structure, joints,
};

use crate::aim::set_joint;
use crate::random::Random;
use crate::{Brief, Stock};

/// How often a change is also made on the other side of the gap, where the design has the same there.
const MIRRORED: f64 = 0.8;

/// Changes designs at random, within what a scenario allows.
pub struct Mover<'a> {
    brief: &'a Brief,
    stocks: Vec<Stock>,
    /// Halfway between where the road starts and ends.
    middle: f64,
}

/// A point of a member.
type Place = (usize, usize);

impl<'a> Mover<'a> {
    pub fn new(brief: &'a Brief, allowed: impl Fn(MaterialId) -> bool) -> Self {
        let route = &brief.challenge.route;
        Self {
            brief,
            stocks: (brief.stocks.iter().copied())
                .filter(|stock| allowed(stock.material))
                .collect(),
            middle: (route.from.x + route.to.x) / 2.0,
        }
    }

    /// The design with one change, or none if that change does not fit it. It can still be impossible.
    pub fn change(&self, design: &Structure, random: &mut Random) -> Option<Structure> {
        let mut design = design.clone();
        let member = random.below(design.members.len().max(1));
        let station = random.below(design.members.get(member)?.stations.len());
        let place = (member, station);
        let mirrored = random.chance(MIRRORED);
        match random.below(24) {
            0..=6 => {
                let steps = -1.0 - random.below(2) as f64;
                self.thicken(&mut design, member, None, steps, mirrored);
            }
            7..=10 => self.thicken(&mut design, member, Some(station), -1.0, mirrored),
            11 => self.thicken(&mut design, member, None, 1.0, mirrored),
            12..=13 => self.thicken(&mut design, member, Some(station), 1.0, mirrored),
            14..=17 => self.shift(&mut design, place, random, mirrored),
            18 => self.add_station(&mut design, member)?,
            19 => remove_station(&mut design, place)?,
            20 => self.remove_member(&mut design, member, mirrored)?,
            21 => self.add_member(&mut design, random)?,
            22 => self.restyle(&mut design, member, random)?,
            _ => self.join(&mut design, random)?,
        }
        Some(design)
    }

    /// The same point on the other side, if a member has one there.
    fn twin(&self, design: &Structure, (member, station): Place) -> Option<Place> {
        let here = design.members[member].stations[station].position;
        let there = Point {
            x: 2.0 * self.middle - here.x,
            y: here.y,
        };
        let material = design.members[member].material;
        let find = |m: usize| {
            let at = (design.members[m].stations.iter())
                .position(|s| (s.position - there).length() < self.brief.grid / 2.0)?;
            Some((m, at))
        };
        // Its own other end before another member that starts there.
        std::iter::once(member)
            .chain((0..design.members.len()).filter(|&m| design.members[m].material == material))
            .find_map(find)
            .filter(|&twin| twin != (member, station))
    }

    /// Changes the height of a point, or of every point, by some steps.
    fn thicken(
        &self,
        design: &mut Structure,
        member: usize,
        station: Option<usize>,
        steps: f64,
        mirrored: bool,
    ) {
        let mut places: Vec<Place> = match station {
            Some(station) => vec![(member, station)],
            None => (0..design.members[member].stations.len())
                .map(|station| (member, station))
                .collect(),
        };
        if mirrored {
            for place in places.clone() {
                if let Some(twin) = self.twin(design, place)
                    && !places.contains(&twin)
                {
                    places.push(twin);
                }
            }
        }
        for (member, station) in places {
            let member = &mut design.members[member];
            if let Some(stock) = self.brief.stock(member.material) {
                let height = &mut member.stations[station].height;
                *height = stock.fit(*height + steps * stock.step);
            }
        }
    }

    /// Moves a point by one step of the grid, with whatever else has a point there.
    fn shift(&self, design: &mut Structure, place: Place, random: &mut Random, mirrored: bool) {
        let ways = [(0.0, 1.0), (0.0, -1.0), (1.0, 0.0), (-1.0, 0.0)];
        let (x, y) = ways[random.below(ways.len())];
        let by = |x| Point { x, y } * self.brief.grid;
        let (member, station) = place;
        let here = design.members[member].stations[station].position;
        let twin = self.twin(design, place).filter(|_| mirrored);
        let there = twin.map(|(m, s)| design.members[m].stations[s].position);
        let together = random.chance(0.7);
        for (m, member) in design.members.iter_mut().enumerate() {
            for (s, at) in member.stations.iter_mut().enumerate() {
                if at.position == here && (together || (m, s) == place) {
                    at.position = here + by(x);
                } else if there == Some(at.position) && (together || twin == Some((m, s))) {
                    at.position = at.position + by(-x);
                }
            }
        }
    }

    fn snap(&self, at: Point) -> Point {
        let snap = |v: f64| (v / self.brief.grid).round() * self.brief.grid;
        Point {
            x: snap(at.x),
            y: snap(at.y),
        }
    }

    /// Adds a point in the middle of the longest stretch.
    fn add_station(&self, design: &mut Structure, member: usize) -> Option<()> {
        let stations = &mut design.members[member].stations;
        let length = |i: usize| (stations[i + 1].position - stations[i].position).length();
        let longest =
            (0..stations.len().checked_sub(1)?).max_by(|&a, &b| length(a).total_cmp(&length(b)))?;
        let (a, b) = (stations[longest], stations[longest + 1]);
        let position = self.snap((a.position + b.position) * 0.5);
        if position == a.position || position == b.position {
            return None;
        }
        let height = a.height.max(b.height);
        stations.insert(longest + 1, Station { position, height });
        Some(())
    }

    fn remove_member(&self, design: &mut Structure, member: usize, mirrored: bool) -> Option<()> {
        let mut gone = vec![member];
        if mirrored && let Some((twin, _)) = self.twin(design, (member, 0)) {
            gone.push(twin);
        }
        gone.sort_unstable();
        gone.dedup();
        if gone.len() == design.members.len() {
            return None;
        }
        for &member in gone.iter().rev() {
            design.members.remove(member);
            // Choices name members by their place in the list.
            design
                .joints
                .retain(|joint| !joint.between.contains(&PartId::Member(member)));
            for part in design.joints.iter_mut().flat_map(|j| &mut j.between) {
                if let PartId::Member(i) = part
                    && *i > member
                {
                    *i -= 1;
                }
            }
        }
        Some(())
    }

    /// Adds a straight member between two members, or from one to the ground.
    fn add_member(&self, design: &mut Structure, random: &mut Random) -> Option<()> {
        let stock = random.pick(&self.stocks)?;
        let from = self.somewhere_on(random.pick(&design.members)?, random)?;
        let to = if random.chance(0.5) {
            self.somewhere_on(&random.pick(&self.brief.site.anchors)?.body, random)?
        } else {
            self.somewhere_on(random.pick(&design.members)?, random)?
        };
        if from == to {
            return None;
        }
        let height = stock.fit(stock.usual * 0.5);
        let member = |ends: [Point; 2]| Member {
            material: stock.material,
            curve: CurveType::Straight,
            stations: ends.map(|position| Station { position, height }).to_vec(),
            road: false,
            placement: Placement::Centred,
        };
        let mirror = |p: Point| Point {
            x: 2.0 * self.middle - p.x,
            y: p.y,
        };
        let new = member([from, to]);
        let twin = member([mirror(from), mirror(to)]);
        design.members.push(new);
        if random.chance(MIRRORED) && mirror(from) != to && mirror(from) != from {
            design.members.push(twin);
        }
        Some(())
    }

    fn somewhere_on(&self, member: &Member, random: &mut Random) -> Option<Point> {
        let path = member.path().ok()?;
        // Straight stretches have a point at each end only.
        let i = random.below(path.len().checked_sub(1)?);
        let share = random.below(5) as f64 / 4.0;
        let (a, b) = (path[i].position, path[i + 1].position);
        Some(self.snap(a + (b - a) * share))
    }

    /// Changes the material, the curve or the side of a member.
    fn restyle(&self, design: &mut Structure, member: usize, random: &mut Random) -> Option<()> {
        let member = &mut design.members[member];
        match random.below(3) {
            0 => {
                let old = self.brief.stock(member.material)?;
                let new = random.pick(&self.stocks)?;
                member.material = new.material;
                for station in &mut member.stations {
                    station.height = new.fit(station.height * new.usual / old.usual);
                }
            }
            1 => {
                member.curve = match member.curve {
                    CurveType::Straight if member.stations.len() > 2 => CurveType::Smooth,
                    CurveType::Smooth => CurveType::Straight,
                    _ => return None,
                }
            }
            _ => {
                let sides = [Placement::Centred, Placement::Left, Placement::Right];
                member.placement = *random.pick(&sides)?;
            }
        }
        Some(())
    }

    /// Changes the type of a joint.
    fn join(&self, design: &mut Structure, random: &mut Random) -> Option<()> {
        let all = joints(design, &self.brief.site).ok()?;
        let joint = random.pick(&all)?;
        let choice = *random.pick(&joint.choices)?;
        set_joint(design, joint.between, joint.near, choice);
        Some(())
    }
}

fn remove_station(design: &mut Structure, (member, station): Place) -> Option<()> {
    let stations = &mut design.members[member].stations;
    if stations.len() < 3 {
        return None;
    }
    stations.remove(station);
    Some(())
}

#[cfg(test)]
mod tests {
    use bh_model::{JointSetting, JointType};

    use super::*;

    fn line(points: &[(f64, f64)]) -> Member {
        Member {
            material: MaterialId::Timber,
            curve: CurveType::Straight,
            stations: (points.iter())
                .map(|&(x, y)| Station {
                    position: Point { x, y },
                    height: 0.5,
                })
                .collect(),
            road: false,
            placement: Placement::Centred,
        }
    }

    /// Over a gap from -10 to 10.
    fn brief() -> Brief {
        serde_json::from_value(serde_json::json!({
            "id": "", "name": "", "width": 1.0, "grid": 1.0,
            "site": { "anchors": [] },
            "stocks": [{ "material": "timber", "usual": 0.5, "step": 0.1, "lowest": 0.2 }],
            "challenge": {
                "vehicle": { "axles": [], "centreHeight": 1.0, "speed": 1.0 },
                "route": { "from": { "x": -10.0, "y": 0.0 }, "to": { "x": 10.0, "y": 0.0 } },
                "goal": [], "achievements": [],
            },
        }))
        .unwrap()
    }

    #[test]
    fn a_change_is_mirrored_where_the_other_side_is_the_same() {
        let brief = brief();
        let mover = Mover::new(&brief, |_| true);
        let props = [
            line(&[(-10.0, -3.0), (-4.0, 0.0)]),
            line(&[(10.0, -3.0), (4.0, 0.0)]),
        ];
        let mut design = Structure::from(props.to_vec());
        mover.thicken(&mut design, 0, Some(1), -1.0, true);
        let heights = |design: &Structure| -> Vec<f64> {
            (design.members.iter().flat_map(|m| &m.stations))
                .map(|s| (s.height * 10.0).round())
                .collect()
        };
        assert_eq!(heights(&design), [5.0, 4.0, 5.0, 4.0]);
        mover.thicken(&mut design, 0, Some(1), -9.0, false);
        // Never thinner than a player can make it.
        assert_eq!(heights(&design), [5.0, 2.0, 5.0, 4.0]);
        let mut random = Random::new(3);
        mover.shift(&mut design, (0, 1), &mut random, true);
        let [a, b] = [0, 1].map(|m| design.members[m].stations[1].position);
        assert_ne!(a, Point { x: -4.0, y: 0.0 });
        assert_eq!((a.x, a.y), (-b.x, b.y));
    }

    #[test]
    fn choices_for_joints_follow_their_members_when_one_goes() {
        let brief = brief();
        let members = [0.0, 1.0, 2.0].map(|y| line(&[(-5.0, y), (6.0, y)]));
        let mut design = Structure::from(members.to_vec());
        let setting = |a, b| JointSetting {
            between: [PartId::Member(a), b],
            near: Point { x: 0.0, y: 0.0 },
            joint: JointType::Separate,
        };
        design.joints = vec![
            setting(0, PartId::Member(1)),
            setting(0, PartId::Member(2)),
            setting(2, PartId::Anchor(1)),
        ];
        let mover = Mover::new(&brief, |_| true);
        mover.remove_member(&mut design, 1, false).unwrap();
        let left = [setting(0, PartId::Member(1)), setting(1, PartId::Anchor(1))];
        assert_eq!(design.joints, left);
    }
}
