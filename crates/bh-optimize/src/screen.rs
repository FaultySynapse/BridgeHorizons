//! A quick look at a design with the solver of the load tool, which takes about a fiftieth of the time of
//! a test and mostly tells how that would end.

use bh_model::{Challenge, Point, Structure, TestLoad};
use bh_sim::{Analysis, with_road};

use crate::Brief;

/// Places that the vehicle stands at, evenly along the route.
const PLACES: usize = 12;

/// How much of what it can take is used, where that is most.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Use {
    /// Of members, and of ground that can break.
    pub solid: f64,
    /// Of glue and bolts. A bridge can stand without them where it lies on the ground.
    pub bonds: f64,
    /// The same of how soil clings to what is in it. It may let go without harm.
    pub clings: f64,
}

/// What the design takes while the vehicle stands still at places along the way,
/// if nothing gave way. `None` if something is loose or cannot be analysed.
pub fn quick_look(brief: &Brief, structure: &Structure) -> Option<Use> {
    // The road weighs more than a car. A design without a way across is looked at as it is.
    let route = &brief.challenge.route;
    let structure = with_road(structure, &brief.site, route).unwrap_or_else(|_| structure.clone());
    let analysis = Analysis::new(&structure, &brief.site, brief.width).ok()?;
    let Challenge { vehicle, route, .. } = &brief.challenge;
    let across = route.to - route.from;
    let mut most = Use::default();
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
        most.solid = (result.stress.iter())
            .chain(result.pilings.iter().map(|state| &state.stress))
            .fold(most.solid, |most, share| most.max(share.worst()));
        for bond in &result.bonds {
            let most = if bond.clings {
                &mut most.clings
            } else {
                &mut most.bonds
            };
            *most = most.max(bond.used);
        }
    }
    Some(most)
}
