//! Glue and bolts: how they share a load, and how they let go.

mod support;

use bh_fea::{
    Axis, Bond, FeaError, IsotropicElastic, Loads, MaterialPoint, Mesh, Model, Motion, MotionError,
    Section, Solver, Spot, Stiffness, Tie, Vec2,
};
use support::E;

const STEP: f64 = 1.0 / 120.0;
const DENSITY: f64 = 7850.0;
const LIMIT: f64 = 1e-3;

/// Two bars 1 m deep and wide that lie over each other for `lap` metres. The first is held at its
/// far left end, 4 m from the lap, and the other goes on to the right for as long. Bolts are spread
/// over all they share, `stiffness` for each square metre.
///
/// Neither gets thinner when it is pulled, so that they are as rods.
struct Lap {
    model: Model,
    lap: f64,
    /// The first element of the second bar, and how many each has.
    second: usize,
}

impl Lap {
    const SIZE: f64 = 0.25;

    fn new(lap: f64, stiffness: f64) -> Self {
        let length = 4.0 + lap;
        let along = (length / Self::SIZE).round() as usize;
        let bar = |from: f64| Mesh::mapped(along, 2, 0, move |s, t| [from + length * s, t - 0.5]);
        let mut mesh = bar(0.0);
        let supports = (0..mesh.nodes.len())
            .filter(|&n| mesh.nodes[n][0] == 0.0)
            .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
            .collect();
        let (_, second) = mesh.append(&bar(4.0));
        // Three in each direction for each element.
        let columns = (lap / Self::SIZE).round() as usize;
        let share = lap / (columns * 2 * 9) as f64;
        let local = |i: usize| 2.0 * (i as f64 + 0.5) / 3.0 - 1.0;
        let spots = (0..columns * 2)
            .flat_map(|e| (0..9).map(move |i| (e, [local(i / 3), local(i % 3)])))
            .map(|(e, local)| {
                let at = |element| MaterialPoint { element, local };
                let tie = Tie {
                    a: at(second - columns * 2 + e),
                    b: at(second + e),
                    stiffness: Stiffness::uniform(stiffness * share),
                };
                Spot { tie, facing: None }
            })
            .collect();
        let rod = Section {
            material: IsotropicElastic::new(E, 0.0).unwrap(),
            thickness: 1.0,
        };
        let model = Model {
            mesh,
            sections: vec![rod],
            supports,
            ties: vec![],
            contacts: vec![],
            rollers: vec![],
            bonds: vec![Bond {
                spots,
                limit: LIMIT,
            }],
            cables: vec![],
        };
        Self { model, lap, second }
    }

    /// Pulls evenly at the far right end.
    fn pull(&self, model: &Model, newtons: f64) -> Loads {
        let mut loads = Loads::new(model);
        let last = model.mesh.elements.len() - 2;
        for element in [last, last + 1] {
            for y in [-0.577_350_269_189_625_8, 0.577_350_269_189_625_8] {
                let at = MaterialPoint {
                    element,
                    local: [1.0, y],
                };
                loads.point(model, at, [newtons / 4.0, 0.0]).unwrap();
            }
        }
        loads
    }

    /// What it holds as two rods, by Volkersen's theory of lap joints: the ends of the lap take more
    /// than their share.
    fn strength(&self, stiffness: f64) -> f64 {
        let half = (2.0 * stiffness / E).sqrt() * self.lap / 2.0;
        stiffness * LIMIT * self.lap * half.tanh() / half
    }
}

#[test]
fn the_ends_of_a_lap_take_most_as_volkersen_says() {
    // From bolts that share evenly to ones where the ends take over three times the average.
    for (lap, stiffness) in [(1.0, 1e10), (2.0, 1e11), (4.0, 2.5e11)] {
        let joint = Lap::new(lap, stiffness);
        let solver = Solver::new(joint.model.clone()).unwrap();
        let strength = joint.strength(stiffness);
        let pulled = solver.solve(&joint.pull(&joint.model, strength)).unwrap();
        // The outermost bolts are a sixth of an element from the end.
        let decay = (2.0 * stiffness / E).sqrt();
        let (half, off) = (lap / 2.0, Lap::SIZE / 6.0);
        let expected = (decay * (half - off)).cosh() / (decay * half).cosh();
        let used = solver.bonds_used(&pulled)[0];
        assert!(
            (used / expected - 1.0).abs() < 0.01,
            "{used} not {expected}"
        );
    }
}

#[test]
fn a_lap_holds_just_below_its_strength_and_comes_apart_just_above() {
    let (lap, stiffness) = (2.0, 1e11);
    let joint = Lap::new(lap, stiffness);
    let strength = joint.strength(stiffness);
    for (share, holds) in [(0.95, true), (1.05, false)] {
        let mut motion = Motion::new(joint.model.clone(), &[DENSITY], 0.002).unwrap();
        motion
            .rest(&joint.pull(&joint.model, 0.95 * strength))
            .unwrap();
        let loads = joint.pull(&joint.model, share * strength);
        if !holds {
            // Nothing has moved, and it can go on from here.
            assert_eq!(motion.rest(&loads), Err(MotionError::NoRest));
        }
        let all = motion.model().bonds[0].spots.len();
        let mut counts = vec![];
        for _ in 0..60 {
            motion.step(&loads, STEP).unwrap();
            counts.push(motion.let_go());
        }
        let left = motion.model().bonds[0].spots.len();
        assert_eq!(all - left, counts.iter().sum::<usize>());
        let end = MaterialPoint {
            element: joint.second,
            local: [0.0, 0.0],
        };
        let moved = motion.displacement_at(end)[0];
        if holds {
            assert_eq!(left, all);
            assert!(moved < 0.01, "{moved}");
            assert!(motion.bonds_used()[0] > 0.9);
        } else {
            // From both ends inwards, not all at once.
            assert!(counts[0] > 0 && counts[0] < all / 4, "{counts:?}");
            assert_eq!(left, 0);
            assert!(moved > 1.0, "{moved}");
            assert_eq!(motion.bonds_used(), [0.0]);
        }
    }
}

#[test]
fn one_spot_that_lets_go_needs_no_new_factorisation() {
    let stiffness = 1e11;
    let joint = Lap::new(2.0, stiffness);
    let mut model = joint.model.clone();
    // At the end of the lap, where it takes the most.
    let weak = Bond {
        spots: vec![model.bonds[0].spots.pop().unwrap()],
        limit: 1e-3 * LIMIT,
    };
    model.bonds.push(weak);
    let loads = joint.pull(&model, 0.5 * joint.strength(stiffness));
    let mut motion = Motion::new(model, &[DENSITY], 0.002).unwrap();
    // The first two differ in length from those before, which takes a new one each.
    for _ in 0..4 {
        motion.step(&loads, STEP).unwrap();
    }
    let before = motion.work();
    assert_eq!(motion.let_go(), 1);
    for _ in 0..4 {
        motion.step(&loads, STEP).unwrap();
    }
    assert_eq!(motion.work().factorisations, before.factorisations);
    let tries = motion.work().iterations - before.iterations;
    assert!(tries <= 4 * 4, "{tries}");
}

/// A block on a square foot, glued all along where they meet, both turned by `angle`. The foot is
/// held at its underside.
fn glued(angle: f64) -> Model {
    let (sin, cos) = angle.sin_cos();
    let turn = |x: f64, y: f64| [x * cos - y * sin, x * sin + y * cos];
    let mut mesh = Mesh::mapped(2, 2, 0, |s, t| turn(s, t - 1.0));
    let supports = (0..mesh.nodes.len())
        .filter(|&n| {
            let [x, y] = mesh.nodes[n];
            (y * cos - x * sin + 1.0).abs() < 1e-9
        })
        .flat_map(|n| [(n, Axis::X), (n, Axis::Y)])
        .collect();
    let (_, block) = mesh.append(&Mesh::mapped(2, 2, 0, turn));
    let spots = (0..6)
        .map(|i| {
            let (column, along) = (i / 3, 2.0 * ((i % 3) as f64 + 0.5) / 3.0 - 1.0);
            let at = |element, across| MaterialPoint {
                element,
                local: [along, across],
            };
            Spot {
                tie: Tie {
                    a: at(block + 2 * column, -1.0),
                    b: at(2 * column + 1, 1.0),
                    stiffness: Stiffness::uniform(1e11 / 6.0),
                },
                facing: Some([-sin, cos]),
            }
        })
        .collect();
    Model {
        mesh,
        sections: vec![support::steel(1.0)],
        supports,
        ties: vec![],
        contacts: vec![],
        rollers: vec![],
        bonds: vec![Bond { spots, limit: 1e-3 }],
        cables: vec![],
    }
}

#[test]
fn glue_gives_way_to_a_pull_or_a_shear_but_not_to_a_push() {
    for angle in [0.0, 1.0, 2.5] {
        let model = glued(angle);
        let solver = Solver::new(model.clone()).unwrap();
        let (sin, cos) = f64::sin_cos(angle);
        let used = |[along, away]: Vec2| {
            let mut loads = Loads::new(&model);
            let force = [along * cos - away * sin, along * sin + away * cos];
            loads
                .body(&model, |e| if e < 4 { [0.0; 2] } else { force })
                .unwrap();
            solver.bonds_used(&solver.solve(&loads).unwrap())[0]
        };
        // As much as an even pull would take.
        let pulled = used([0.0, 1e8]);
        assert!((1.0..1.2).contains(&pulled), "{pulled}");
        // Pressed, it only widens a little.
        let pushed = used([0.0, -1e8]);
        assert!(pushed < 0.1 * pulled, "{pushed}");
        assert!(used([1e8, 0.0]) > 1.0);
    }
}

#[test]
fn a_part_that_turns_does_not_wear_its_glue() {
    // Both blocks hang from one corner and swing down together, a long way from how they were built.
    let mut model = glued(0.0);
    model.supports = vec![(0, Axis::X), (0, Axis::Y)];
    let mut motion = Motion::new(model.clone(), &[DENSITY], 0.002).unwrap();
    let mut loads = Loads::new(&model);
    loads.body(&model, |_| [0.0, -DENSITY * 9.81]).unwrap();
    let mut furthest = 0.0f64;
    for _ in 0..180 {
        motion.step(&loads, STEP).unwrap();
        assert_eq!(motion.let_go(), 0);
        let [x, y] = motion.displacement_at(MaterialPoint {
            element: 7,
            local: [1.0, 1.0],
        });
        furthest = furthest.max(x.hypot(y));
        assert!(motion.bonds_used()[0] < 0.01);
    }
    assert!(furthest > 2.0, "{furthest}");
}

#[test]
fn bonds_that_make_no_sense_are_refused() {
    let with = |change: fn(&mut Bond)| {
        let mut model = glued(0.0);
        change(&mut model.bonds[0]);
        Solver::new(model).err()
    };
    assert_eq!(with(|_| ()), None);
    let number = Some(FeaError::InvalidNumber);
    assert_eq!(with(|bond| bond.limit = 0.0), number);
    assert_eq!(with(|bond| bond.limit = f64::NAN), number);
    assert_eq!(with(|bond| bond.spots[0].facing = Some([0.0; 2])), number);
    let missing = Some(FeaError::MissingReference);
    assert_eq!(with(|bond| bond.spots[0].tie.a.element = 99), missing);
}
