//! A test in which a vehicle drives over the structure.

use bh_fea::Motion;
use bh_model::{Moment, Route, Site, Structure, Vehicle};

use crate::SimError;
use crate::results::BondState;
use crate::road::with_road;
use crate::test_run::{Frame, Recording, TestRun};
use crate::vehicle::{MovingVehicle, VehicleState};

pub struct Crossing {
    run: TestRun,
    vehicle: MovingVehicle,
    started: bool,
}

/// The next part of a test, with where the vehicle is in each frame.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CrossingRecording {
    pub structure: Recording,
    /// One for each frame, in the same order.
    pub vehicle: Vec<VehicleState>,
}

impl CrossingRecording {
    /// What a [`Judge`](bh_model::Judge) of one vehicle and no stationary loads needs to see.
    pub fn moments(&self) -> impl Iterator<Item = Moment> {
        (self.structure.frames.iter().zip(&self.vehicle)).map(|(frame, vehicle)| Moment {
            time: frame.time,
            vehicles: vec![vehicle.progress()],
            loads: Vec::new(),
            stress: most_used(frame),
        })
    }
}

/// The most that any material or bond takes of what it can, or infinity once something gave way.
/// Ground that slides may give way under whatever stands on it, as long as that holds.
fn most_used(Frame { mesh, result, .. }: &Frame) -> f64 {
    let bonds = || result.bonds.iter().filter(|bond| !bond.clings);
    // It can break and be relieved between two frames.
    if *mesh > 0 || bonds().any(BondState::has_let_go) {
        return f64::INFINITY;
    }
    let of_bonds = bonds().map(|bond| bond.used);
    let of_pilings = result.pilings.iter().map(|state| &state.stress);
    (result.stress.iter().chain(of_pilings))
        .map(|share| share.worst())
        .chain(of_bonds)
        .fold(0.0, f64::max)
}

impl Crossing {
    /// Starts like [`TestRun::new`], with the vehicle about to leave the ground. If no member is marked
    /// as road, it is that of [`with_road`].
    pub fn new(
        structure: &Structure,
        site: &Site,
        width: f64,
        vehicle: &Vehicle,
        route: &Route,
    ) -> Result<Self, SimError> {
        if !(vehicle.is_usable() && route.is_usable()) {
            return Err(SimError::InvalidVehicle);
        }
        let run = match with_road(structure, site, route) {
            Ok(structure) => TestRun::new(&structure, site, width)?,
            // This says which member is at fault.
            Err(_) => TestRun::new(structure, site, width)?,
        };
        Ok(Self {
            vehicle: MovingVehicle::new(vehicle, route, run.ways()),
            run,
            started: false,
        })
    }

    /// The structure as it is now.
    pub fn structure(&self) -> &Motion {
        self.run.structure()
    }

    /// The vehicle as it is now.
    pub fn vehicle(&self) -> &VehicleState {
        self.vehicle.state()
    }

    /// Whether the simulation had to give up. No more frames will come.
    pub fn is_stuck(&self) -> bool {
        self.run.is_stuck()
    }

    /// Carries on for this many frames and returns them. The first part also has the start.
    pub fn record(&mut self, frames: usize) -> CrossingRecording {
        let mut recording = CrossingRecording::default();
        if !self.started {
            self.started = true;
            self.add_frames(0, &mut recording);
        }
        for _ in 0..frames {
            self.add_frames(1, &mut recording);
        }
        recording
    }

    /// At a break the first of two frames is of the moment before, and so is its vehicle.
    fn add_frames(&mut self, count: usize, recording: &mut CrossingRecording) {
        let before = self.vehicle.state().clone();
        let part = self.run.record(count, &mut self.vehicle);
        let mut stands_on = self.vehicle.stands_on().iter();
        if stands_on.any(|&(element, at)| self.run.has_brought_down(element, at)) {
            self.vehicle.fall();
        }
        if self.vehicle.falls() {
            self.vehicle.see_land(self.run.land());
        }
        if let Some((_, repeated)) = part.frames.split_last() {
            recording
                .vehicle
                .extend(repeated.iter().map(|_| before.clone()));
            recording.vehicle.push(self.vehicle.state().clone());
        }
        recording.structure.meshes.extend(part.meshes);
        recording.structure.frames.extend(part.frames);
    }
}

#[cfg(test)]
mod tests {
    use crate::results::{AnalysisResult, BondState, PilingState, Share};

    use super::*;

    #[test]
    fn a_joint_or_a_piling_near_its_limit_counts_as_much_as_a_member() {
        let frame_of = |stress: f64, bonds: &[(f64, f64)], mesh: usize| {
            let stress = Share {
                tension: stress,
                compression: 0.0,
            };
            let bonds = bonds.iter().map(|&(used, left)| BondState {
                joint: 0,
                used,
                left,
                clings: false,
            });
            Frame {
                time: 0.0,
                mesh,
                result: AnalysisResult {
                    stress: vec![Share::default(), stress],
                    strain: vec![],
                    displacements: vec![],
                    weights: vec![],
                    ground: vec![],
                    bonds: bonds.collect(),
                    soil: vec![],
                    pilings: vec![],
                },
            }
        };
        let used = |stress, bonds: &[_], mesh| most_used(&frame_of(stress, bonds, mesh));
        assert_eq!(used(0.5, &[], 0), 0.5);
        assert_eq!(used(0.5, &[(0.2, 1.0), (0.95, 1.0)], 0), 0.95);
        assert_eq!(used(0.5, &[(0.2, 1.0)], 0), 0.5);
        let mut frame = frame_of(0.5, &[], 0);
        frame.result.pilings = vec![PilingState {
            displacement: [0.0; 2],
            stress: Share {
                tension: 0.1,
                compression: 0.7,
            },
        }];
        assert_eq!(most_used(&frame), 0.7);
        // A part of a joint let go, or a member broke.
        assert_eq!(used(0.5, &[(0.2, 0.99)], 0), f64::INFINITY);
        assert_eq!(used(0.5, &[(0.2, 1.0)], 1), f64::INFINITY);
        // Soil slid along what is in it, which harms neither.
        let mut frame = frame_of(0.5, &[(1.0, 0.4), (0.7, 1.0)], 0);
        frame.result.bonds[0].clings = true;
        assert_eq!(most_used(&frame), 0.7);
    }
}
