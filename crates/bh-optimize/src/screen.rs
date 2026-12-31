//! A quick look at a design with the solver of the load tool, which takes about a fiftieth of the time of
//! a test and mostly tells how that would end.

use bh_model::{Challenge, Point, Structure, TestLoad};
use bh_sim::{Analysis, BondState};

use crate::Brief;

/// Places that the vehicle stands at, evenly along the route.
const PLACES: usize = 12;

/// The most that anything takes of what it can while the vehicle stands still at places along the way,
/// if nothing gave way. `None` if something is loose or cannot be analysed.
pub fn most_used(brief: &Brief, structure: &Structure) -> Option<f64> {
    let analysis = Analysis::new(structure, &brief.site, brief.width).ok()?;
    let Challenge { vehicle, route, .. } = &brief.challenge;
    let across = route.to - route.from;
    let mut most: f64 = 0.0;
    for place in 1..PLACES {
        let middle = route.from.x + across.x * place as f64 / PLACES as f64;
        let loads: Vec<TestLoad> = (vehicle.axles.iter())
            .filter_map(|axle| {
                let x = middle + vehicle.centre() - axle.position;
                let share = (x - route.from.x) / across.x;
                (0.0..=1.0).contains(&share).then_some(TestLoad {
                    position: Point {
                        x,
                        y: route.from.y + across.y * share,
                    },
                    mass: axle.mass,
                })
            })
            .collect();
        let result = analysis.under(&loads).ok()?.result;
        most = (result.stress.iter().map(|share| share.worst()))
            .chain(result.pilings.iter().map(|state| state.stress.worst()))
            .chain(result.bonds.iter().map(|bond: &BondState| bond.used))
            .fold(most, f64::max);
    }
    Some(most)
}
