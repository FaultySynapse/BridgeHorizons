use bh_model::*;
use bh_sim::*;
use std::time::Instant;
fn s(x: f64, y: f64, h: f64) -> Station {
    Station {
        position: Point { x, y },
        height: h,
    }
}
fn m(c: CurveType, st: Vec<Station>) -> Member {
    Member {
        material: MaterialId::Steel,
        curve: c,
        stations: st,
        road: false,
    }
}
fn main() {
    let r: f64 = std::env::args().nth(1).unwrap().parse().unwrap();
    let site = Site {
        anchors: vec![Anchor {
            body: m(CurveType::Straight, vec![s(-1., 0., 2.), s(1., 0., 2.)]),
        }],
    };
    let st = Structure::from(vec![
        m(CurveType::Straight, vec![s(0., 0., 0.5), s(5., 0., 0.5)]),
        m(CurveType::Circle, vec![s(0.5, 0., 2. * r)]),
    ]);
    let mut run = TestRun::new(&st, &site, 4.0).unwrap();
    let model = run.structure().model();
    println!(
        "nodes {} elements {} contact points {:?}",
        model.mesh.nodes.len(),
        model.mesh.elements.len(),
        model
            .contacts
            .iter()
            .map(|c| (c.points.len(), c.line.len()))
            .collect::<Vec<_>>()
    );
    let whole = Instant::now();
    for _ in 0..75 {
        run.record(1, &mut OwnWeightOnly);
    }
    println!(
        "r {r}: {:.1} s {:?}",
        whole.elapsed().as_secs_f64(),
        run.structure().work()
    );
}
