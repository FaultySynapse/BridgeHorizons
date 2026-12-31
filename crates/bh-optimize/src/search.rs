use std::collections::HashSet;

use bh_model::{Structure, structure_cost};

use crate::moves::Mover;
use crate::random::Random;
use crate::screen::most_used;
use crate::starts::{Start, starts};
use crate::tester::{Tried, try_design};
use crate::{Aim, Brief, aims, parallel};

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

/// `report` hears a line now and then on how it is going.
pub fn search(brief: &Brief, effort: Effort, report: &mut dyn FnMut(String)) -> Finds {
    let aims = aims(brief);
    let mut log = Log {
        best: vec![None; aims.len()],
        ..Log::default()
    };
    let starts = starts(brief, |_| true);
    // Thinner ones first, up to the first that holds.
    let beams: Vec<_> = starts.iter().filter(|start| start.kind == "beam").collect();
    let first_to_hold = |start: &&Start| {
        let is_worth_it =
            |beam: &&Structure| most_used(brief, beam).is_some_and(|used| used <= 1.0 + DOUBT);
        (start.designs.iter().filter(is_worth_it))
            .filter_map(|beam| try_design(brief, beam.clone()))
            .find(|tried| tried.passed)
    };
    let mut beam = None;
    for tried in parallel::map(&beams, first_to_hold).into_iter().flatten() {
        keep_cheaper(&mut beam, &tried);
        log.add(&aims, tried);
    }
    let dearest = (beam.as_ref()).map_or(f64::INFINITY, |beam| DEAREST_START * beam.cost);
    report("beams tried".to_owned());

    for (at, aim) in aims.iter().enumerate() {
        let turn = |kind: usize| Random::new(effort.seed ^ ((at * 1000 + kind) as u64) << 20);
        let improve = |(kind, start): &(usize, Look), known: Option<f64>| {
            let mut run = Run {
                brief,
                aim,
                at,
                best: known,
                log: Vec::new(),
            };
            run.improve(start.clone(), effort.looks / 2, &mut turn(*kind));
            run.log
        };
        let rivals: Vec<_> = rivals(brief, aim, dearest)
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
                .filter_map(|i| Some((RIVALS + i, look(brief, aim, best.structure.clone())?)))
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
        crashed: log.crashed,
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
}

/// `None` if the design is impossible, not held, or ruled out by the aim.
fn look(brief: &Brief, aim: &Aim, structure: Structure) -> Option<Look> {
    let structure = aim.comply(brief, structure)?;
    let cost = cost_of(brief, &structure)?;
    let used = most_used(brief, &structure)? / aim.most_used();
    Some(Look {
        structure,
        cost,
        used,
    })
}

fn cost_of(brief: &Brief, structure: &Structure) -> Option<f64> {
    structure_cost(structure, &brief.site, brief.width).ok()
}

/// The most promising kinds of bridge, each in its best thickness.
fn rivals(brief: &Brief, aim: &Aim, dearest: f64) -> Vec<Look> {
    let starts = starts(brief, |material| aim.allows(material));
    let mut rivals: Vec<Look> = parallel::map(&starts, |start| {
        (start.designs.iter())
            .filter(|design| cost_of(brief, design).is_some_and(|cost| cost <= dearest))
            .filter_map(|design| look(brief, aim, design.clone()))
            .min_by(|a, b| a.badness().total_cmp(&b.badness()))
    })
    .into_iter()
    .flatten()
    .collect();
    rivals.sort_by(|a, b| a.badness().total_cmp(&b.badness()));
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
    log: Vec<Tried>,
}

impl Run<'_> {
    /// Changes the design again and again, and goes on from what is better or hardly worse. Whatever is
    /// cheaper than the best so far and looks as if it holds is tested, and dropped if it does not.
    fn improve(&mut self, from: Look, looks: usize, random: &mut Random) {
        let mover = Mover::new(self.brief, |material| self.aim.allows(material));
        let mut seen = HashSet::new();
        let mut current = from;
        self.confirm(&current);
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
            let Some(next) = look(self.brief, self.aim, changed) else {
                continue;
            };
            if next.badness() < limit && self.confirm(&next) {
                current = next;
            }
        }
    }

    /// Tests a design if it would be the best yet. Says no if it fails.
    fn confirm(&mut self, design: &Look) -> bool {
        if design.used > 1.0 + DOUBT || self.best.is_some_and(|best| design.cost >= best) {
            return true;
        }
        let Some(tried) = try_design(self.brief, design.structure.clone()) else {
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
