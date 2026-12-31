//! The player's design (members, joints, materials), the place it stands in (anchors, supply) and the rules that apply to it (cost, the main goal, achievements).
//!
//! This crate must not depend on analysis, rendering or UI.
//! Units are SI. The design plane is x right, y up.

mod achievements;
mod bond;
mod clearance;
mod cost;
mod curve;
mod error;
mod geometry;
mod handbook;
mod height;
mod joint;
mod layer;
mod load;
mod material;
mod member;
mod outline;
mod placement;
mod rules;
mod score;
mod shape;
mod site;
mod supply;
mod trim;
mod vehicle;

pub use achievements::{Achievement, Design, Standing, TestSoFar};
pub use bond::Bond;
pub use clearance::{Area, Passing};
pub use cost::{CostBreakdown, CostItem, CostLine, cost_breakdown, structure_cost};
pub use curve::CurveType;
pub use error::ModelError;
pub use geometry::Point;
pub use handbook::{Handbook, JointEntry, MaterialEntry};
pub use height::HeightProfile;
pub use joint::{Joint, JointSetting, JointType, PartError, PartId, cut_back, displaced, joints};
pub use load::TestLoad;
pub use material::{Material, MaterialId};
pub use member::{Member, ROAD_MASS, Station, Structure};
pub use outline::{EdgePoint, Outline, Strip};
pub use placement::Placement;
pub use rules::{Judge, Moment, Outcome, PassRule, Progress, Reason, Verdict};
pub use score::{Challenge, Decided, Report, Score};
pub use shape::Shape;
pub use site::{Anchor, End, Site};
pub use supply::{Fastening, JointKind, Supply};
pub use trim::{MemberPart, Trim, Trimmed, member_outlines, member_parts, toggle_trim, trimmed};
pub use vehicle::{Axle, Route, Vehicle};
