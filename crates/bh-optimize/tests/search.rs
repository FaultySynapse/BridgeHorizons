//! Whole searches in a small gap, where each test is quick.

use bh_model::{
    Achievement, Anchor, Axle, Challenge, CurveType, JointType, MaterialId, Member, PassRule,
    Placement, Point, Route, Site, Station, Structure, Vehicle, joints,
};
use bh_optimize::{Brief, Effort, Finds, Stock, search, try_design};

const WIDTH: f64 = 1.0;

fn member(material: MaterialId, ends: [(f64, f64); 2], height: f64) -> Member {
    let station = |(x, y)| Station {
        position: Point { x, y },
        height,
    };
    Member {
        material,
        curve: CurveType::Straight,
        stations: ends.map(station).to_vec(),
        road: false,
        placement: Placement::Centred,
    }
}

/// A van over 6 m, between blocks of concrete.
fn brief(achievements: Vec<Achievement>) -> Brief {
    let bank = |from, to| Anchor {
        body: member(MaterialId::Concrete, [(from, -2.0), (to, -2.0)], 4.0),
        goes_on: None,
    };
    let stock = |material, usual, step, lowest| Stock {
        material,
        usual,
        step,
        lowest,
    };
    Brief {
        id: "small".to_owned(),
        name: "Small".to_owned(),
        site: Site {
            anchors: vec![bank(-7.0, -3.0), bank(3.0, 7.0)],
            ..Site::default()
        },
        challenge: Challenge {
            vehicle: Vehicle {
                axles: [0.0, 3.0]
                    .map(|position| Axle {
                        position,
                        mass: 6000.0,
                    })
                    .to_vec(),
                centre_height: 1.0,
                speed: 5.0,
            },
            route: Route {
                from: Point { x: -7.0, y: 0.0 },
                to: Point { x: 7.0, y: 0.0 },
            },
            goal: vec![
                PassRule::VehiclesCross { within: 30.0 },
                PassRule::CostsAtMost { cost: 1.0 },
            ],
            achievements,
        },
        stocks: vec![
            stock(MaterialId::Timber, 0.5, 0.1, 0.2),
            stock(MaterialId::Concrete, 0.8, 0.1, 0.2),
        ],
        width: WIDTH,
        grid: 1.0,
    }
}

fn run(brief: &Brief, looks: usize) -> Finds {
    search(brief, Effort { looks, seed: 1 }, &mut |_| {})
}

#[test]
fn finds_something_cheaper_than_a_plain_beam_that_a_player_could_draw() {
    // Timber is bolted to concrete until the player chooses otherwise.
    let bolted = JointType::Bolted;
    let brief = brief(vec![Achievement::WithoutJoints { joint: bolted }]);
    let finds = run(&brief, 24);
    let beam = finds.beam.expect("a thick enough beam holds");
    let mut thinner = beam.structure.clone();
    let step = brief.stock(thinner.members[0].material).unwrap().step;
    for station in &mut thinner.members[0].stations {
        station.height -= step;
    }
    assert!(try_design(&brief, thinner).is_none_or(|thinner| !thinner.passed));
    let costs: Vec<f64> = (finds.best.iter())
        .map(|(aim, tried)| {
            let tried = (tried.as_ref()).unwrap_or_else(|| panic!("nothing for {}", aim.name));
            // The test says the same again.
            let again = try_design(&brief, tried.structure.clone()).unwrap();
            assert!(again.passed);
            assert_eq!(again.cost, tried.cost);
            for member in &tried.structure.members {
                let stock = brief.stock(member.material).expect("it is on offer");
                for Station { position, height } in &member.stations {
                    assert_eq!(position.x.fract(), 0.0);
                    assert_eq!(position.y.fract(), 0.0);
                    assert!((stock.fit(*height) - height).abs() < 1e-9 && *height > 0.0);
                }
            }
            tried.cost
        })
        .collect();
    assert!(costs[0] < 0.9 * beam.cost, "{costs:?} for {}", beam.cost);
    // An achievement on top cannot make it cheaper.
    assert!(costs.iter().all(|&cost| cost >= costs[0]), "{costs:?}");
    let boltless = &finds.best[1].1.as_ref().unwrap().structure;
    let joints = joints(boltless, &brief.site).unwrap();
    assert!(!joints.is_empty());
    assert!((joints.iter()).all(|joint| !joint.joint.is_same_type(bolted)));
    assert!(finds.crashed.is_empty());
}

#[test]
fn the_same_seed_finds_the_same() {
    let mut brief = brief(vec![]);
    brief.stocks.truncate(1);
    let structures = |finds: Finds| -> Vec<Option<Structure>> {
        (finds.best.into_iter())
            .map(|(_, tried)| tried.map(|tried| tried.structure))
            .collect()
    };
    assert_eq!(structures(run(&brief, 6)), structures(run(&brief, 6)));
}

#[test]
fn a_margin_costs_more_than_just_passing() {
    let finds = run(&brief(vec![]), 0);
    let [just, clear] = [0, 1].map(|at| finds.best[at].1.as_ref().unwrap());
    assert_eq!(clear.earned, [true]);
    assert_eq!(just.passed, clear.passed);
    assert!(clear.cost >= just.cost);
}

#[test]
fn a_bridge_that_breaks_does_not_pass_and_one_over_budget_does() {
    let brief = brief(vec![]);
    let beam = |height| {
        let beam = member(MaterialId::Concrete, [(-4.0, 0.0), (4.0, 0.0)], height);
        try_design(&brief, Structure::from(vec![beam])).unwrap()
    };
    assert!(!beam(0.2).passed);
    assert!(beam(1.0).passed);
}
