//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use std::ops::Range;

use bh_model::{
    Achievement, Challenge, Design, Handbook, HeightProfile, JointType, Member, Outline, PartId,
    PassRule, Point, Route, Site, Structure, TestLoad, Trim,
};
use bh_sim::{
    Analysis, AnalysisMesh, AnalysisResult, BondState, Frame, Loaded, OutsideForce, PilingState,
    Share, SoilState, Stretch, Trial, VehicleState, ramps, with_road,
};
use js_sys::{Array, Float32Array, Float64Array, Object, Reflect, Uint32Array};
use serde::Serialize;
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

fn read<T: DeserializeOwned>(value: JsValue) -> Result<T, JsError> {
    serde_wasm_bindgen::from_value(value).map_err(JsError::from)
}

/// `x0, y0, x1, y1` and so on, which is `Outline` in `app/src/engine/types.ts`.
fn flatten(points: &[Point]) -> Vec<f64> {
    points.iter().flat_map(|p| [p.x, p.y]).collect()
}

/// The boundary, then each hole, as plain numbers.
fn rings_of(outline: &Outline) -> Vec<Vec<f64>> {
    outline.rings().map(flatten).collect()
}

/// For each member, the pieces that trimming leaves of it, each as the rings of its outline.
#[wasm_bindgen(js_name = memberOutlines)]
pub fn member_outlines(structure: JsValue, site: JsValue) -> Result<JsValue, JsError> {
    let members = bh_model::member_outlines(&read(structure)?, &read(site)?)
        .map_err(|error| JsError::from(error.reason))?;
    let rings: Vec<Vec<_>> = (members.iter())
        .map(|pieces| pieces.iter().map(rings_of).collect())
        .collect();
    Ok(serde_wasm_bindgen::to_value(&rings)?)
}

/// `MemberPart` in `app/src/engine/types.ts`, but with the rings of its area as plain numbers.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MemberPart {
    member: usize,
    is_trimmed: bool,
    toggled: Vec<Trim>,
    rings: Vec<Vec<f64>>,
}

/// Every part of the members that something splits, also those that are trimmed.
#[wasm_bindgen(js_name = memberParts)]
pub fn member_parts(structure: JsValue, site: JsValue) -> Result<JsValue, JsError> {
    let parts = bh_model::member_parts(&read(structure)?, &read(site)?)
        .map_err(|error| JsError::from(error.reason))?;
    let parts: Vec<MemberPart> = (parts.into_iter())
        .map(|part| MemberPart {
            member: part.member,
            is_trimmed: part.is_trimmed,
            toggled: part.toggled,
            rings: rings_of(&part.outline),
        })
        .collect();
    Ok(serde_wasm_bindgen::to_value(&parts)?)
}

/// A station halfway between each two of a member's.
#[wasm_bindgen(js_name = memberMiddles)]
pub fn member_middles(member: JsValue) -> Result<JsValue, JsError> {
    let middles = read::<Member>(member)?.middles()?;
    Ok(serde_wasm_bindgen::to_value(&middles)?)
}

/// Points along the middle of a member, with the height at each.
#[wasm_bindgen(js_name = memberAxis)]
pub fn member_axis(member: JsValue) -> Result<JsValue, JsError> {
    let axis = read::<Member>(member)?.axis()?;
    Ok(serde_wasm_bindgen::to_value(&axis)?)
}

/// The same along its line, through every point the player placed.
#[wasm_bindgen(js_name = memberPath)]
pub fn member_path(member: JsValue) -> Result<JsValue, JsError> {
    let path = read::<Member>(member)?.path()?;
    Ok(serde_wasm_bindgen::to_value(&path)?)
}

#[wasm_bindgen(js_name = withHeightProfile)]
pub fn with_height_profile(member: JsValue, profile: JsValue) -> Result<JsValue, JsError> {
    let profile = read::<HeightProfile>(profile)?;
    let shaped = read::<Member>(member)?.with_height_profile(profile)?;
    Ok(serde_wasm_bindgen::to_value(&shaped)?)
}

/// `JointShape` in `app/src/engine/types.ts`, but with the rings of its region as plain numbers.
#[derive(Serialize)]
struct JointShape {
    between: [PartId; 2],
    near: Point,
    joint: JointType,
    kept: PartId,
    /// Both ends of each piece, one after the other.
    edge: Vec<f64>,
    choices: Vec<JointType>,
    rings: Vec<Vec<f64>>,
}

/// Every joint of a structure, with itself and with the ground.
#[wasm_bindgen(js_name = structureJoints)]
pub fn structure_joints(structure: JsValue, site: JsValue) -> Result<JsValue, JsError> {
    let joints = bh_model::joints(&read(structure)?, &read(site)?)
        .map_err(|error| JsError::from(error.reason))?;
    let shapes: Vec<JointShape> = (joints.into_iter())
        .map(|joint| JointShape {
            between: joint.between,
            near: joint.near,
            joint: joint.joint,
            kept: joint.kept,
            edge: joint.edge.iter().flat_map(|piece| flatten(piece)).collect(),
            choices: joint.choices,
            rings: rings_of(&joint.region),
        })
        .collect();
    // The app writes null for what the player has not chosen.
    let as_null = serde_wasm_bindgen::Serializer::new().serialize_missing_as_null(true);
    Ok(shapes.serialize(&as_null)?)
}

/// `CostBreakdown` in `app/src/engine/types.ts`.
#[wasm_bindgen(js_name = costBreakdown)]
pub fn cost_breakdown(structure: JsValue, site: JsValue, width: f64) -> Result<JsValue, JsError> {
    let bill =
        bh_model::cost_breakdown(&read::<Structure>(structure)?, &read::<Site>(site)?, width)?;
    Ok(serde_wasm_bindgen::to_value(&bill)?)
}

/// The numbers behind materials and joints on a site, as `Handbook` in `app/src/engine/types.ts`.
#[wasm_bindgen]
pub fn handbook(site: JsValue) -> Result<JsValue, JsError> {
    // The app writes null for a material that does not slide.
    let as_null = serde_wasm_bindgen::Serializer::json_compatible();
    Ok(Handbook::new(&read::<Site>(site)?.supply).serialize(&as_null)?)
}

/// The indices of the members that vehicles on a route would drive on. If none is marked as road, the
/// game picks.
#[wasm_bindgen(js_name = structureRoad)]
pub fn structure_road(
    structure: JsValue,
    site: JsValue,
    route: JsValue,
) -> Result<Vec<usize>, JsError> {
    let structure = with_road(&read(structure)?, &read(site)?, &read(route)?)?;
    Ok((structure.members.iter().enumerate())
        .filter(|(_, member)| member.road)
        .map(|(index, _)| index)
        .collect())
}

/// The ramps on small steps along the road that vehicles would take, in pieces of six numbers: x and y
/// of both ends of what it lies on, and how high it is at each.
#[wasm_bindgen(js_name = structureRamps)]
pub fn structure_ramps(
    structure: JsValue,
    site: JsValue,
    route: JsValue,
) -> Result<Vec<f64>, JsError> {
    let pieces = ramps(&read(structure)?, &read(site)?, &read(route)?)?;
    Ok((pieces.iter())
        .flat_map(|piece| [piece.foot[0], piece.foot[1], piece.rise])
        .flatten()
        .collect())
}

/// What the cost alone decides about each part of the main goal, as `Outcome` in
/// `app/src/engine/types.ts`.
#[wasm_bindgen(js_name = goalBeforeTest)]
pub fn goal_before_test(goal: JsValue, cost: f64) -> Result<JsValue, JsError> {
    let outcomes: Vec<_> = (read::<Vec<PassRule>>(goal)?.iter())
        .map(|rule| rule.before_test(cost))
        .collect();
    Ok(serde_wasm_bindgen::to_value(&outcomes)?)
}

/// How each achievement stands before any test, as `Standing` in `app/src/engine/types.ts`.
#[wasm_bindgen(js_name = achievementsWithinReach)]
pub fn achievements_within_reach(
    achievements: JsValue,
    structure: JsValue,
    site: JsValue,
    cost: f64,
) -> Result<JsValue, JsError> {
    let design = Design::new(&read::<Structure>(structure)?, &read::<Site>(site)?, cost)?;
    let standings: Vec<_> = (read::<Vec<Achievement>>(achievements)?.iter())
        .map(|achievement| achievement.standing(&design, None))
        .collect();
    Ok(serde_wasm_bindgen::to_value(&standings)?)
}

/// Why a structure cannot be analysed, thrown in place of an `Error`.
#[wasm_bindgen]
pub struct AnalysisProblem(bh_sim::SimError);

#[wasm_bindgen]
impl AnalysisProblem {
    #[wasm_bindgen(getter)]
    pub fn reason(&self) -> String {
        self.0.to_string()
    }

    /// The index of the member at fault, if it is one member.
    #[wasm_bindgen(getter)]
    pub fn member(&self) -> Option<usize> {
        self.0.member()
    }
}

/// A structure ready to be loaded, which takes most of the time. Getters copy.
/// `mesh` is `AnalysisMesh` in `app/src/engine/types.ts`.
#[wasm_bindgen]
pub struct LoadableStructure {
    analysis: Analysis,
    mesh: AnalysisMesh,
    sag: f64,
}

#[wasm_bindgen]
impl LoadableStructure {
    #[wasm_bindgen(constructor)]
    pub fn new(
        structure: JsValue,
        site: JsValue,
        width: f64,
        route: JsValue,
    ) -> Result<LoadableStructure, JsValue> {
        let (structure, site): (Structure, Site) = (read(structure)?, read(site)?);
        // Without a possible shape there is no road, and the analysis says which member is at fault.
        let structure = with_road(&structure, &site, &read::<Route>(route)?).unwrap_or(structure);
        let analysis = Analysis::new(&structure, &site, width).map_err(AnalysisProblem)?;
        let mesh = analysis.mesh();
        let sag = analysis.sag();
        Ok(Self {
            analysis,
            mesh,
            sag,
        })
    }

    /// What it does under its own weight and these loads.
    pub fn under(&self, loads: JsValue) -> Result<LoadedStructure, JsValue> {
        let loads: Vec<TestLoad> = read(loads)?;
        let loaded = self.analysis.under(&loads).map_err(AnalysisProblem)?;
        Ok(LoadedStructure(loaded))
    }

    /// The furthest that any point moves under nothing but its own weight, in metres.
    #[wasm_bindgen(getter)]
    pub fn sag(&self) -> f64 {
        self.sag
    }

    #[wasm_bindgen(getter)]
    pub fn nodes(&self) -> Float64Array {
        Float64Array::from(self.mesh.nodes.as_flattened())
    }

    #[wasm_bindgen(getter)]
    pub fn triangles(&self) -> Uint32Array {
        triangles(&self.mesh)
    }

    #[wasm_bindgen(getter)]
    pub fn road(&self) -> Uint32Array {
        road(&self.mesh)
    }

    #[wasm_bindgen(getter)]
    pub fn members(&self) -> Uint32Array {
        members(&self.mesh)
    }

    #[wasm_bindgen(getter, js_name = soilNodes)]
    pub fn soil_nodes(&self) -> Float64Array {
        Float64Array::from(self.mesh.soil.nodes.as_flattened())
    }

    #[wasm_bindgen(getter, js_name = soilTriangles)]
    pub fn soil_triangles(&self) -> Uint32Array {
        indices(self.mesh.soil.triangles.as_flattened())
    }

    #[wasm_bindgen(getter, js_name = soilAnchors)]
    pub fn soil_anchors(&self) -> Uint32Array {
        ends(&self.mesh.soil.anchors)
    }

    #[wasm_bindgen(getter, js_name = pilingNodes)]
    pub fn piling_nodes(&self) -> Float64Array {
        Float64Array::from(self.mesh.pilings.nodes.as_flattened())
    }

    #[wasm_bindgen(getter, js_name = pilingTriangles)]
    pub fn piling_triangles(&self) -> Uint32Array {
        indices(self.mesh.pilings.triangles.as_flattened())
    }

    #[wasm_bindgen(getter, js_name = pilingAnchors)]
    pub fn piling_anchors(&self) -> Uint32Array {
        ends(&self.mesh.pilings.anchors)
    }
}

/// `AnalysisResult` in `app/src/engine/types.ts`, and where the loads stand. Getters copy.
#[wasm_bindgen]
pub struct LoadedStructure(Loaded);

#[wasm_bindgen]
impl LoadedStructure {
    #[wasm_bindgen(getter)]
    pub fn stress(&self) -> Float32Array {
        shares(&self.0.result.stress)
    }

    #[wasm_bindgen(getter)]
    pub fn strain(&self) -> Float32Array {
        stretches(&self.0.result.strain)
    }

    #[wasm_bindgen(getter)]
    pub fn displacements(&self) -> Float64Array {
        Float64Array::from(self.0.result.displacements.as_flattened())
    }

    #[wasm_bindgen(getter)]
    pub fn weights(&self) -> Float32Array {
        outside_forces(&self.0.result.weights)
    }

    #[wasm_bindgen(getter)]
    pub fn ground(&self) -> Float32Array {
        outside_forces(&self.0.result.ground)
    }

    #[wasm_bindgen(getter)]
    pub fn soil(&self) -> Float32Array {
        soil(&self.0.result.soil)
    }

    #[wasm_bindgen(getter, js_name = pilingDisplacements)]
    pub fn piling_displacements(&self) -> Float32Array {
        piling_displacements(&self.0.result.pilings)
    }

    /// For each joint that can give way, its index among all joints, and how much of what it can take
    /// is used, where 1 is the limit.
    #[wasm_bindgen(getter)]
    pub fn bonds(&self) -> Vec<f64> {
        (self.0.result.bonds.iter())
            .flat_map(|bond| [bond.joint as f64, bond.used])
            .collect()
    }

    /// For each load `x, y` and how far the surface moves in each, or four NaN if nothing is
    /// under it.
    #[wasm_bindgen(getter)]
    pub fn standing(&self) -> Vec<f64> {
        (self.0.standing.iter())
            .flat_map(|standing| match standing {
                Some(s) => [
                    s.position[0],
                    s.position[1],
                    s.displacement[0],
                    s.displacement[1],
                ],
                None => [f64::NAN; 4],
            })
            .collect()
    }
}

/// A test of a structure, which records itself in parts.
#[wasm_bindgen]
pub struct RecordedTest(Trial);

#[wasm_bindgen]
impl RecordedTest {
    #[wasm_bindgen(constructor)]
    pub fn new(
        structure: JsValue,
        site: JsValue,
        width: f64,
        challenge: JsValue,
    ) -> Result<RecordedTest, JsValue> {
        let (structure, site): (Structure, Site) = (read(structure)?, read(site)?);
        let challenge: Challenge = read(challenge)?;
        let trial = Trial::new(&structure, &site, width, &challenge);
        Ok(Self(trial.map_err(AnalysisProblem)?))
    }

    /// The next frames, as `TestRecording` in `app/src/engine/types.ts`. Each array has a buffer of
    /// its own, so a worker can transfer them.
    pub fn record(&mut self, frames: usize) -> JsValue {
        let part = self.0.record(frames);
        let meshes = part.structure.meshes.iter().map(|mesh| {
            object([
                (
                    "nodes",
                    Float64Array::from(mesh.nodes.as_flattened()).into(),
                ),
                ("triangles", triangles(mesh).into()),
                ("road", road(mesh).into()),
                ("members", members(mesh).into()),
                (
                    "soilNodes",
                    Float64Array::from(mesh.soil.nodes.as_flattened()).into(),
                ),
                (
                    "soilTriangles",
                    indices(mesh.soil.triangles.as_flattened()).into(),
                ),
                ("soilAnchors", ends(&mesh.soil.anchors).into()),
                (
                    "pilingNodes",
                    Float64Array::from(mesh.pilings.nodes.as_flattened()).into(),
                ),
                (
                    "pilingTriangles",
                    indices(mesh.pilings.triangles.as_flattened()).into(),
                ),
                ("pilingAnchors", ends(&mesh.pilings.anchors).into()),
            ])
        });
        let frames = (part.structure.frames.iter().zip(&part.vehicle))
            .map(|(frame, vehicle)| test_frame(frame, vehicle));
        object([
            ("meshes", meshes.collect::<Array>().into()),
            ("frames", frames.collect::<Array>().into()),
        ])
    }

    /// The score up to the last frame, as `TestReport` in `app/src/engine/types.ts`.
    pub fn report(&self) -> Result<JsValue, JsError> {
        Ok(serde_wasm_bindgen::to_value(&self.0.report())?)
    }

    #[wasm_bindgen(js_name = isOver)]
    pub fn is_over(&self) -> bool {
        self.0.is_over()
    }

    /// Whether it ended because the simulation had to give up.
    #[wasm_bindgen(js_name = isStuck)]
    pub fn is_stuck(&self) -> bool {
        self.0.is_stuck()
    }
}

fn test_frame(frame: &Frame, vehicle: &VehicleState) -> JsValue {
    let wheels = (vehicle.wheels.iter()).map(|w| {
        object([
            ("bottom", point(w.bottom)),
            ("shift", point(w.shift)),
            ("onStructure", point(w.on_structure)),
        ])
    });
    let vehicle = object([
        ("position", point(vehicle.position)),
        ("angle", vehicle.angle.into()),
        ("wheels", wheels.collect::<Array>().into()),
    ]);
    let AnalysisResult {
        stress,
        strain,
        displacements,
        weights,
        ground,
        bonds,
        soil: soil_states,
        pilings,
    } = &frame.result;
    object([
        ("time", frame.time.into()),
        ("mesh", (frame.mesh as u32).into()),
        ("stress", shares(stress).into()),
        ("strain", stretches(strain).into()),
        (
            "displacements",
            rounded(displacements.as_flattened()).into(),
        ),
        ("weights", outside_forces(weights).into()),
        ("ground", outside_forces(ground).into()),
        ("loose", loose(bonds).into()),
        ("soil", soil(soil_states).into()),
        ("pilingDisplacements", piling_displacements(pilings).into()),
        ("vehicle", vehicle),
    ])
}

fn object<const N: usize>(entries: [(&str, JsValue); N]) -> JsValue {
    let object = Object::new();
    for (key, value) in entries {
        Reflect::set(&object, &key.into(), &value).expect("a new object takes any value");
    }
    object.into()
}

fn point([x, y]: [f64; 2]) -> JsValue {
    object([("x", x.into()), ("y", y.into())])
}

/// The share in tension, then in compression, of each node.
fn shares(stress: &[Share]) -> Float32Array {
    let values: Vec<f64> = stress
        .iter()
        .flat_map(|s| [s.tension, s.compression])
        .collect();
    rounded(&values)
}

/// How much longer, then how much shorter, each node's surroundings are.
fn stretches(strain: &[Stretch]) -> Float32Array {
    let values: Vec<f64> = strain.iter().flat_map(|s| [s.longer, s.shorter]).collect();
    rounded(&values)
}

/// For each force `x, y` as built, how far that place has moved in each, and newtons in each.
fn outside_forces(forces: &[OutsideForce]) -> Float32Array {
    let values: Vec<f64> = (forces.iter())
        .flat_map(|f| [f.at, f.shift, f.newtons].concat())
        .collect();
    rounded(&values)
}

/// How far each node has moved in x and y, how much the soil there has sheared for good, and the share of
/// its strength in tension, then in compression.
fn soil(states: &[SoilState]) -> Float32Array {
    let values: Vec<f64> = (states.iter())
        .flat_map(|s| {
            let ([x, y], share) = (s.displacement, s.stress);
            [x, y, s.slid, share.tension, share.compression]
        })
        .collect();
    rounded(&values)
}

/// How far each node has moved in x and y.
fn piling_displacements(states: &[PilingState]) -> Float32Array {
    let values: Vec<f64> = states.iter().flat_map(|s| s.displacement).collect();
    rounded(&values)
}

/// Half the memory, and fine enough to draw.
fn rounded(values: &[f64]) -> Float32Array {
    let values: Vec<f32> = values.iter().map(|&v| v as f32).collect();
    Float32Array::from(values.as_slice())
}

fn triangles(mesh: &AnalysisMesh) -> Uint32Array {
    indices(mesh.triangles.as_flattened())
}

fn road(mesh: &AnalysisMesh) -> Uint32Array {
    indices(mesh.road.as_flattened())
}

/// Where the triangles of each member end.
fn members(mesh: &AnalysisMesh) -> Uint32Array {
    ends(&mesh.member_triangles)
}

fn ends(ranges: &[Range<usize>]) -> Uint32Array {
    indices(&ranges.iter().map(|range| range.end).collect::<Vec<_>>())
}

/// The joints that have let go somewhere, by their index among all joints.
fn loose(bonds: &[BondState]) -> Uint32Array {
    let joints: Vec<usize> = (bonds.iter())
        .filter(|bond| bond.has_let_go())
        .map(|bond| bond.joint)
        .collect();
    indices(&joints)
}

fn indices(nodes: &[usize]) -> Uint32Array {
    let nodes: Vec<u32> = nodes.iter().map(|&node| node as u32).collect();
    Uint32Array::from(nodes.as_slice())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outlines_are_flattened_x_first() {
        let points = [Point { x: 1.0, y: 2.0 }, Point { x: 3.0, y: 4.0 }];
        assert_eq!(flatten(&points), [1.0, 2.0, 3.0, 4.0]);
    }
}
