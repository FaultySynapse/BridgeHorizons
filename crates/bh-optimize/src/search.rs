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

/// How much worse than the best of them a rival may be at the start, as a multiple. By the end this
/// shrinks to 1. Those in a dear material hardly ever catch up, and thin steel takes longest to test.
const WORST_RIVAL: f64 = 1.6;
/// Starts that cost this many times as much as a plain beam that holds are not looked at.
const DEAREST_START: f64 = 2.0;

/// Rivals that stay however far they are behind, so that one kind of bridge is never alone.
const FEWEST: usize = 3;
/// Times in a race that rivals are compared.
const ROUNDS: usize = 6;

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
        let race = |starts: Vec<Vec<Look>>, first_turn: usize, known: Option<f64>| {
            let runs = (starts.into_iter().enumerate())
                .map(|(i, start)| {
                    let turn = (at * 1000 + first_turn + i) as u64;
                    Run {
                        brief,
                        aim,
                        at,
                        crashes: &crashes,
                        best: known,
                        current: start[0].clone(),
                        start,
                        seen: HashSet::new(),
                        random: Random::new(effort.seed ^ turn << 20),
                        log: Vec::new(),
                    }
                })
                .collect();
            race(runs, effort.looks / 2)
        };
        for tried in race(rivals(brief, aim, dearest(aim), &crashes), 0, None) {
            log.add(&aims, tried);
        }
        if let Some(best) = log.best[at].clone() {
            report(format!("{}: ${:.0} so far", aim.name, best.cost));
            let finals = (look(brief, aim, best.structure, &crashes))
                .map_or(Vec::new(), |look| vec![vec![look]; FINALS]);
            for tried in race(finals, RIVALS, Some(best.cost)) {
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
    rivals.truncate(RIVALS);
    rivals
}

/// Improves rivals side by side. After each round, those that are too far behind drop out.
fn race(runs: Vec<Run>, looks: usize) -> Vec<Tried> {
    let mut runs: Vec<Mutex<Run>> = runs.into_iter().map(Mutex::new).collect();
    let mut log = Vec::new();
    parallel::map(&runs, |run| run.lock().unwrap().start());
    for round in 0..ROUNDS {
        let standings: Vec<Standing> = (runs.iter_mut())
            .map(|run| {
                let run = run.get_mut().unwrap();
                Standing {
                    confirmed: run.best,
                    hoped: run.current.badness(),
                }
            })
            .collect();
        let mut stays = who_stays(&standings, round).into_iter();
        for (run, stays) in runs.iter_mut().zip(stays.clone()) {
            if !stays {
                log.append(&mut run.get_mut().unwrap().log);
            }
        }
        runs.retain(|_| stays.next().is_some_and(|stays| stays));
        let first = looks * round / ROUNDS;
        let last = looks * (round + 1) / ROUNDS;
        parallel::map(&runs, |run| {
            let mut run = run.lock().unwrap();
            for look in first..last {
                run.improve(1.0 - look as f64 / looks as f64);
            }
        });
    }
    for run in runs {
        log.append(&mut run.into_inner().unwrap().log);
    }
    log
}

/// How a rival is doing.
#[derive(Debug, Clone, Copy)]
struct Standing {
    /// The cost of its cheapest that passed.
    confirmed: Option<f64>,
    /// How bad the design is that it works on, which may never have passed.
    hoped: f64,
}

/// Which rivals go on to this round. Only what passed sets the bar. One that has nothing yet gets half of
/// the race to find something, if others have.
fn who_stays(standings: &[Standing], round: usize) -> Vec<bool> {
    let left = 1.0 - round as f64 / ROUNDS as f64;
    let confirmed = standings.iter().filter_map(|standing| standing.confirmed);
    let Some(best) = confirmed.reduce(f64::min) else {
        return vec![true; standings.len()];
    };
    let limit = best * (1.0 + (WORST_RIVAL - 1.0) * left);
    let score = |standing: &Standing| match standing.confirmed {
        Some(cost) => cost,
        None if left > 0.5 => standing.hoped,
        None => f64::INFINITY,
    };
    let mut order: Vec<usize> = (0..standings.len()).collect();
    order.sort_by(|&a, &b| score(&standings[a]).total_cmp(&score(&standings[b])));
    let mut stays = vec![false; standings.len()];
    for (place, &rival) in order.iter().enumerate() {
        let score = score(&standings[rival]);
        stays[rival] = score.is_finite() && (place < FEWEST || score <= limit);
    }
    stays
}

/// One rival on its way.
struct Run<'a> {
    brief: &'a Brief,
    aim: &'a Aim,
    /// Which of the [`aims`] it is.
    at: usize,
    crashes: &'a Crashes,
    /// The cost of the cheapest that a test confirmed.
    best: Option<f64>,
    /// Its thicknesses, from the most promising on.
    start: Vec<Look>,
    current: Look,
    /// Every design that it looked at, as text.
    seen: HashSet<String>,
    random: Random,
    log: Vec<Tried>,
}

impl Run<'_> {
    /// Starts from a thickness that holds, if there is one. That is worth more than one that costs less.
    fn start(&mut self) {
        for look in std::mem::take(&mut self.start) {
            if look.is_worth_a_test() && self.confirm(&look) {
                self.current = look;
                return;
            }
        }
    }

    /// Changes the design once, and goes on from what is better or hardly worse. Whatever is cheaper than
    /// the best so far and looks as if it holds is tested, and dropped if it does not. `left` is the share
    /// of the race that is still to come.
    fn improve(&mut self, left: f64) {
        let mover = Mover::new(self.brief, |material| self.aim.allows(material));
        let changes = 1 + self.random.below(3);
        let changed = (0..changes).try_fold(self.current.structure.clone(), |design, _| {
            mover.change(&design, &mut self.random)
        });
        let Some(changed) = changed.filter(|d| self.seen.insert(format!("{d:?}"))) else {
            return;
        };
        let limit = self.current.badness() * (1.0 + DETOUR * left * left);
        // The price is known long before the stress.
        if cost_of(self.brief, &changed).is_none_or(|cost| cost >= limit) {
            return;
        }
        let Some(next) = look(self.brief, self.aim, changed, self.crashes) else {
            return;
        };
        if next.badness() < limit && self.confirm(&next) {
            self.current = next;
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
            crashes: &crashes,
            best: None,
            current: from[0].clone(),
            start: from.to_vec(),
            seen: HashSet::new(),
            random: Random::new(1),
            log: Vec::new(),
        };
        run.start();
        let passed: Vec<bool> = run.log.iter().map(|tried| tried.passed).collect();
        assert_eq!(passed, [false, true]);
        assert_eq!(run.best, Some(from[1].cost));
        assert_eq!(run.current.cost, from[1].cost);
    }

    #[test]
    fn only_rivals_that_passed_set_the_bar() {
        let passed = |cost| Standing {
            confirmed: Some(cost),
            hoped: cost,
        };
        let hoping = Standing {
            confirmed: None,
            hoped: 500.0,
        };
        let standings = [hoping, passed(1000.0), passed(1500.0), passed(1700.0)];
        assert_eq!(who_stays(&standings, 0), [true, true, true, false]);
        // It had its chance, so there is room for another.
        assert_eq!(who_stays(&standings, 3), [false, true, true, true]);
        // Without anything that passed, nobody can be told apart.
        assert_eq!(who_stays(&[hoping; 5], 5), [true; 5]);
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
