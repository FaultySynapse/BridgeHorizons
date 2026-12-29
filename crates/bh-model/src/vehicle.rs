use serde::{Deserialize, Serialize};

use crate::Point;

/// Something that drives across during a test, from left to right.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Vehicle {
    pub axles: Vec<Axle>,
    /// How high its centre of mass is above the road, in metres.
    pub centre_height: f64,
    /// The speed it starts with and tries to keep, in m/s.
    pub speed: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Axle {
    /// Metres behind the front of the vehicle.
    pub position: f64,
    /// The mass this axle carries on level road, in kilograms.
    pub mass: f64,
}

/// Where a vehicle comes from and goes to. Everything left of `from` and right of `to` is level
/// road that never moves. In between, it drives on the ground and on whatever has been built.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Route {
    pub from: Point,
    pub to: Point,
}

impl Vehicle {
    /// Whether it could stand and drive: axles in at least two places, and sizes that make sense.
    pub fn is_usable(&self) -> bool {
        let positive = |v: f64| v.is_finite() && v > 0.0;
        self.axles
            .iter()
            .all(|a| a.position.is_finite() && positive(a.mass))
            && (self.axles.iter()).any(|a| a.position != self.axles[0].position)
            && positive(self.centre_height)
            && positive(self.speed)
    }

    pub fn mass(&self) -> f64 {
        self.axles.iter().map(|a| a.mass).sum()
    }

    /// Metres from the front to the centre of mass, which follows from what each axle carries.
    pub fn centre(&self) -> f64 {
        self.axles.iter().map(|a| a.mass * a.position).sum::<f64>() / self.mass()
    }
}

impl Route {
    pub fn is_usable(&self) -> bool {
        self.from.is_finite() && self.to.is_finite() && self.from.x < self.to.x
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vehicle(axles: &[(f64, f64)]) -> Vehicle {
        Vehicle {
            axles: (axles.iter())
                .map(|&(position, mass)| Axle { position, mass })
                .collect(),
            centre_height: 1.0,
            speed: 5.0,
        }
    }

    #[test]
    fn the_centre_is_nearer_to_the_heavier_axle() {
        let v = vehicle(&[(1.0, 1000.0), (5.0, 3000.0)]);
        assert_eq!((v.mass(), v.centre()), (4000.0, 4.0));
    }

    #[test]
    fn a_vehicle_that_could_not_stand_is_not_usable() {
        assert!(vehicle(&[(0.0, 1.0), (1.0, 1.0)]).is_usable());
        for axles in [
            &[][..],
            &[(0.0, 1.0)],
            &[(2.0, 1.0), (2.0, 1.0)],
            &[(0.0, 1.0), (1.0, 0.0)],
            &[(0.0, 1.0), (f64::NAN, 1.0)],
        ] {
            assert!(!vehicle(axles).is_usable(), "{axles:?}");
        }
        let mut still = vehicle(&[(0.0, 1.0), (1.0, 1.0)]);
        still.speed = 0.0;
        assert!(!still.is_usable());
    }

    #[test]
    fn a_route_goes_from_left_to_right() {
        let (a, b) = (Point { x: 0.0, y: 0.0 }, Point { x: 9.0, y: 1.0 });
        assert!(Route { from: a, to: b }.is_usable());
        assert!(!Route { from: b, to: a }.is_usable());
        assert!(!Route { from: a, to: a }.is_usable());
    }
}
