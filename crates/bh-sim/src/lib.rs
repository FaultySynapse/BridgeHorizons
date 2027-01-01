//! Joins the design in `bh-model` to the solver in `bh-fea`, so that neither knows the other.
//!
//! Each member is meshed on its own along its length, tied to the others where they overlap,
//! and held where it meets the ground. `docs/tech/analysis.md` explains why.

mod analysis;
mod body;
mod build;
mod cables;
mod carve;
mod contact;
mod crossing;
mod error;
mod forces;
mod join;
mod land;
mod landing;
mod loads;
mod overlaps;
mod ramps;
mod results;
mod road;
mod round;
mod shapes;
mod surface;
mod sweep;
mod test_run;
mod trial;
mod vehicle;

pub use analysis::{Analysis, Loaded, Standing};
pub use crossing::{Crossing, CrossingRecording};
pub use error::SimError;
pub use forces::OutsideForce;
pub use ramps::RampPiece;
pub use results::{
    AnalysisMesh, AnalysisResult, BondState, PilingMesh, PilingState, Share, SoilMesh, SoilState,
    Stretch,
};
pub use road::{ramps, with_road};
pub use test_run::{FRAMES_PER_SECOND, Force, Frame, LoadCase, OwnWeightOnly, Recording, TestRun};
pub use trial::Trial;
pub use vehicle::{Driving, Support, VehicleState, Wheel};
