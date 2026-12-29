//! A test in which a vehicle drives over the structure.

use bh_fea::Motion;
use bh_model::{Judge, Moment, Route, Site, Structure, Vehicle};

use crate::SimError;
use crate::test_run::{FRAMES_PER_SECOND, Recording, TestRun};
use crate::vehicle::{Driving, MovingVehicle, Support, VehicleState};

// PLACEHOLDER: when a test ends, until its scenario decides (#46). In seconds.

/// How long it goes on once nothing more will come of the vehicle, to show what the structure does.
const LINGER: usize = 2;
/// The longest a test can take.
const LONGEST: usize = 40;
/// A vehicle slower than this has stopped, in m/s.
const STOPPED: f64 = 0.05;

pub struct Crossing {
    run: TestRun,
    vehicle: MovingVehicle,
    started: bool,
    frames: usize,
    /// Frames since the vehicle arrived, fell or stopped.
    idle_frames: usize,
}

/// The next part of a test, with where the vehicle is in each frame.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CrossingRecording {
    pub structure: Recording,
    /// One for each frame, in the same order.
    pub vehicle: Vec<VehicleState>,
}

impl CrossingRecording {
    /// Shows this part of the test to a judge of one vehicle and no stationary loads. Show it every
    /// part, in order.
    ///
    /// # Panics
    ///
    /// If the judge expects anything else in the test.
    pub fn show_to(&self, judge: &mut Judge) {
        for (frame, vehicle) in self.structure.frames.iter().zip(&self.vehicle) {
            judge.see(&Moment {
                time: frame.time,
                vehicles: vec![vehicle.progress()],
                loads: Vec::new(),
                stress: if frame.mesh > 0 {
                    // It can break and be relieved between two frames.
                    f64::INFINITY
                } else {
                    (frame.result.stress.iter()).fold(0.0, |most, s| s.abs().max(most))
                },
            });
        }
    }
}

impl Crossing {
    /// Starts like [`TestRun::new`], with the vehicle about to leave the road.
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
        Ok(Self {
            run: TestRun::new(structure, site, width)?,
            vehicle: MovingVehicle::new(vehicle, route),
            started: false,
            frames: 0,
            idle_frames: 0,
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

    /// Whether there is nothing more to see. It can still be carried on.
    pub fn is_over(&self) -> bool {
        self.is_stuck()
            || self.idle_frames >= LINGER * FRAMES_PER_SECOND
            || self.frames >= LONGEST * FRAMES_PER_SECOND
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
            self.frames += 1;
            let state = self.vehicle.state();
            let idle = state.driving == Driving::Arrived
                || state.support() == Support::Nothing
                || state.velocity[0].hypot(state.velocity[1]) < STOPPED;
            self.idle_frames = if idle { self.idle_frames + 1 } else { 0 };
        }
        recording
    }

    /// At a break the first of two frames is of the moment before, and so is its vehicle.
    fn add_frames(&mut self, count: usize, recording: &mut CrossingRecording) {
        let before = self.vehicle.state().clone();
        let part = self.run.record(count, &mut self.vehicle);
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
