use std::collections::HashSet;
use std::sync::Mutex;

use bh_model::{MaterialId, Structure, structure_cost};

use crate::guard::guarded;
use crate::moves::Mover;
use crate::random::Random;
use crate::screen::quick_look;
use crate::starts::{beams, starts};
use crate::tester::{Tried, try_design, try_for};
use crate::{Aim, Brief, Stock, aims, parallel};

/// Different bridges that are improved side by side for each aim. It does not depend on the computer,
/// so that neither do the finds.
const RIVALS: usize = 8;
/// Of those, how many go on from the best so far in the second half. It has a different turn for each.
const FINALS: usize = 4;
/// A design that takes more than its aim allows by this much is not worth a test. Stress at a single
/// point can go past the limit in the quick look, where the bridge would still hold.
const DOUBT: f64 = 0.3;
/// How much worse it is to be over the limit, as a share of the cost for each time that limit.
const OVERLOAD: f64 = 1.5;
/// How much worse a design may be than the one it comes from at the start, as a share. It can lead to one
/// that is better than both. This shrinks to nothing.
const DETOUR: f64 = 0.1;

/// How much worse than the best of them a rival may be at the start, as a multiple. Those in a dear
/// material hardly ever catch up, and thin steel takes longest to test.
const WORST_RIVAL: f64 = 1.6;
/// Starts that cost this many times as much as a plain beam that holds are not looked at.
const DEAREST_START: f64 = 2.0;

/// How long to search.
#[derive(Debug, Clone, Copy)]
pub struct Effort {
    /// Designs that each rival looks at.
    pub looks: usize,
    /// Another seed takes other turns, and so can find other designs.
    pub seed: u64,
}

/// What a search came up with.
#[derive(Debug, Clone)]
pub struct Finds {
    /// Each aim with the cheapest design for it, if any did it.
    pub best: Vec<(Aim, Option<Tried>)>,
    /// The cheapest plain beam that passes.
    pub beam: Option<Tried>,
    /// Designs that crashed the simulation.
    pub crashed: Vec<Structure>,
    pub tests: usize,
}

/// Tries beams of one material from the thinnest on, up to the first that holds.
fn try_beams(brief: &Brief, stock: &Stock) -> Vec<Tried> {
    let mut all = Vec::new();
    for beam in beams(brief, stock) {
        all.extend(try_design(brief, beam));
        if all.last().is_some_and(|tried| tried.passed) {
            break;
        }
    }
    all
}

/// `report` hears a line now and then on how it is going.
pub fn search(brief: &Brief, effort: Effort, report: &mut dyn FnMut(String)) -> Finds {
    let aims = aims(brief);
    let mut log = Log {
        best: vec![None; aims.len()],
        ..Log::default()
    };
    let crashes = Crashes::default();
    // Nobody would call a cable a beam.
    let stocks: Vec<&Stock> = (brief.stocks.iter())
        .filter(|stock| stock.material != MaterialId::Cable)
        .collect();
    let tried = parallel::map(&stocks, |stock| try_beams(brief, stock));
    let mut beam = None;
    let mut costs: Vec<(MaterialId, f64)> = Vec::new();
    for tried in tried.into_iter().flatten() {
        if tried.passed {
            costs.push((tried.structure.members[0].material, tried.cost));
            keep_cheaper(&mut beam, &tried);
        }
        log.add(&aims, tried);
    }
    let dearest = |aim: &Aim| {
        (costs.iter().filter(|(material, _)| aim.allows(*material)))
            .map(|(_, cost)| DEAREST_START * cost)
            .reduce(f64::min)
            .unwrap_or(f64::INFINITY)
    };
    report("beams tried".to_owned());

    for (at, aim) in aims.iter().enumerate() {
        let turn = |kind: usize| Random::new(effort.seed ^ ((at * 1000 + kind) as u64) << 20);
        let improve = |(kind, start): &(usize, Vec<Look>), known: Option<f64>| {
            let mut run = Run {
                brief,
                aim,
                at,
                best: known,
                crashes: &crashes,
                log: Vec::new(),
            };
            run.improve(start, effort.looks / 2, &mut turn(*kind));
            run.log
        };
        let rivals: Vec<_> = rivals(brief, aim, dearest(aim), &crashes)
            .into_iter()
            .enumerate()
            .collect();
        for tried in parallel::map(&rivals, |rival| improve(rival, None))
            .into_iter()
            .flatten()
        {
            log.add(&aims, tried);
        }
        if let Some(best) = log.best[at].clone() {
            report(format!("{}: ${:.0} so far", aim.name, best.cost));
            let finals: Vec<_> = (0..FINALS)
                .filter_map(|i| {
                    let best = look(brief, aim, best.structure.clone(), &crashes)?;
                    Some((RIVALS + i, vec![best]))
                })
                .collect();
            for tried in parallel::map(&finals, |start| improve(start, Some(best.cost)))
                .into_iter()
                .flatten()
            {
                log.add(&aims, tried);
            }
        }
        let cost = (log.best[at].as_ref()).map_or("nothing found".to_owned(), |tried| {
            format!("${:.0}", tried.cost)
        });
        report(format!("{}: {cost}, after {} tests", aim.name, log.tests));
    }
    Finds {
        best: aims.into_iter().zip(log.best).collect(),
        beam,
        crashed: [log.crashed, crashes.into_inner().unwrap()].concat(),
        tests: log.tests,
    }
}

fn keep_cheaper(best: &mut Option<Tried>, tried: &Tried) {
    if best.as_ref().is_none_or(|best| tried.cost < best.cost) {
        *best = Some(tried.clone());
    }
}

/// Everything that was tested, as far as it matters.
#[derive(Default)]
struct Log {
    /// The cheapest for each aim, whichever aim it was found for.
    best: Vec<Option<Tried>>,
    crashed: Vec<Structure>,
    tests: usize,
}

impl Log {
    fn add(&mut self, aims: &[Aim], tried: Tried) {
        self.tests += 1;
        for (at, aim) in aims.iter().enumerate() {
            if aim.is_met(at, &tried) {
                keep_cheaper(&mut self.best[at], &tried);
            }
        }
        if tried.crashed {
            self.crashed.push(tried.structure);
        }
    }
}

/// A design after a quick look at it.
#[derive(Debug, Clone)]
struct Look {
    structure: Structure,
    cost: f64,
    /// How many times the limit of the aim anything takes.
    used: f64,
}

impl Look {
    /// What the search makes small: the cost, and more for what would not hold.
    fn badness(&self) -> f64 {
        self.cost * (1.0 + OVERLOAD * (self.used - 1.0).max(0.0))
    }

    fn is_worth_a_test(&self) -> bool {
        self.used <= 1.0 + DOUBT
    }
}

/// `None` if the design is impossible, not held, or ruled out. Adds it to `crashes` if it crashes.
fn look(brief: &Brief, aim: &Aim, structure: Structure, crashes: &Crashes) -> Option<Look> {
    guarded(|| look_at(brief, aim, structure.clone())).unwrap_or_else(|| {
        crashes.lock().unwrap().push(structure);
        None
    })
}

/// Designs that crashed the quick look.
type Crashes = Mutex<Vec<Structure>>;

fn look_at(brief: &Brief, aim: &Aim, structure: Structure) -> Option<Look> {
    let structure = aim.comply(brief, structure)?;
    let cost = cost_of(brief, &structure)?;
    let used = aim.load_factor(quick_look(brief, &structure)?);
    Some(Look {
        structure,
        cost,
        used,
    })
}

fn cost_of(brief: &Brief, structure: &Structure) -> Option<f64> {
    structure_cost(structure, &brief.site, brief.width).ok()
}

/// The most promising kinds of bridge, each with its thicknesses from the best on.
fn rivals(brief: &Brief, aim: &Aim, dearest: f64, crashes: &Crashes) -> Vec<Vec<Look>> {
    let starts = starts(brief, |material| aim.allows(material));
    let mut rivals = parallel::map(&starts, |start| {
        let mut looks: Vec<Look> = (start.designs.iter())
            .filter(|design| cost_of(brief, design).is_some_and(|cost| cost <= dearest))
            .filter_map(|design| look(brief, aim, design.clone(), crashes))
            .collect();
        looks.sort_by(|a, b| a.badness().total_cmp(&b.badness()));
        looks
    });
    rivals.retain(|looks| !looks.is_empty());
    rivals.sort_by(|a, b| a[0].badness().total_cmp(&b[0].badness()));
    let best = rivals.first().map_or(0.0, |looks| looks[0].badness());
    rivals.retain(|looks| looks[0].badness() <= WORST_RIVAL * best);
    rivals.truncate(RIVALS);
    rivals
}

/// One rival on its way.
struct Run<'a> {
    brief: &'a Brief,
    aim: &'a Aim,
    /// Which of the [`aims`] it is.
    at: usize,
    /// The cost of the cheapest that a test confirmed.
    best: Option<f64>,
    crashes: &'a Crashes,
    log: Vec<Tried>,
}

impl Run<'_> {
    /// Changes the design again and again, and goes on from what is better or hardly worse. Whatever is
    /// cheaper than the best so far and looks as if it holds is tested, and dropped if it does not.
    fn improve(&mut self, from: &[Look], looks: usize, random: &mut Random) {
        let mover = Mover::new(self.brief, |material| self.aim.allows(material));
        let mut seen = HashSet::new();
        // Something that holds is worth more to start from than something that costs less.
        let holds = |look: &&Look| look.is_worth_a_test() && self.confirm(look);
        let Some(mut current) = from.iter().find(holds).or(from.first()).cloned() else {
            return;
        };
        for done in 0..looks {
            let left = 1.0 - done as f64 / looks as f64;
            let changes = 1 + random.below(3);
            let changed = (0..changes).try_fold(current.structure.clone(), |design, _| {
                mover.change(&design, random)
            });
            let Some(changed) = changed.filter(|d| seen.insert(format!("{d:?}"))) else {
                continue;
            };
            let limit = current.badness() * (1.0 + DETOUR * left * left);
            // The price is known long before the stress.
            if cost_of(self.brief, &changed).is_none_or(|cost| cost >= limit) {
                continue;
            }
            let Some(next) = look(self.brief, self.aim, changed, self.crashes) else {
                continue;
            };
            if next.badness() < limit && self.confirm(&next) {
                current = next;
            }
        }
    }

    /// Tests a design if it would be the best yet. Says no if it fails.
    fn confirm(&mut self, design: &Look) -> bool {
        if !design.is_worth_a_test() || self.best.is_some_and(|best| design.cost >= best) {
            return true;
        }
        let Some(tried) = try_for(self.brief, design.structure.clone(), self.at) else {
            return false;
        };
        let holds = self.aim.is_met(self.at, &tried);
        if holds {
            self.best = Some(tried.cost);
        }
        self.log.push(tried);
        holds
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rival_starts_from_the_first_thickness_that_holds() {
        let brief = Brief::example();
        let aims = aims(&brief);
        let crashes = Crashes::default();
        let beams = beams(&brief, &brief.stocks[0]);
        // As if the quick look liked one that breaks.
        let from = [0, 8].map(|i| Look {
            structure: beams[i].clone(),
            cost: cost_of(&brief, &beams[i]).unwrap(),
            used: 1.0,
        });
        let mut run = Run {
            brief: &brief,
            aim: &aims[0],
            at: 0,
            best: None,
            crashes: &crashes,
            log: Vec::new(),
        };
        run.improve(&from, 0, &mut Random::new(1));
        let passed: Vec<bool> = run.log.iter().map(|tried| tried.passed).collect();
        assert_eq!(passed, [false, true]);
        assert_eq!(run.best, Some(from[1].cost));
    }

    #[test]
    fn the_quick_look_counts_the_road_and_finds_more_in_a_thinner_beam() {
        let brief = Brief::example();
        let beams = beams(&brief, &brief.stocks[0]);
        let look = |beam: &Structure| quick_look(&brief, beam).unwrap().solid;
        assert!(look(&beams[2]) > 1.5 * look(&beams[6]));
        // Marked as road, it has the same surface that it gets by itself.
        let mut marked = beams[4].clone();
        marked.members[0].road = true;
        assert_eq!(look(&marked), look(&beams[4]));
    }
}
