//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use bh_model::{HeightProfile, Member, Point, Site, Structure};
use bh_sim::{AnalysisMesh, AnalysisResult};
use js_sys::{Float32Array, Float64Array, Uint32Array};
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

fn read<T: DeserializeOwned>(value: JsValue) -> Result<T, JsError> {
    serde_wasm_bindgen::from_value(value).map_err(JsError::from)
}

/// `x0, y0, x1, y1` and so on, which is `Outline` in `app/src/engine/types.ts`.
fn flatten(points: &[Point]) -> Vec<f64> {
    points.iter().flat_map(|p| [p.x, p.y]).collect()
}

/// The member's boundary, then each of its holes. Copied out of WebAssembly memory, so a worker can
/// transfer them.
#[wasm_bindgen(js_name = memberOutline)]
pub fn member_outline(member: JsValue) -> Result<Vec<Float64Array>, JsError> {
    let outline = read::<Member>(member)?.outline()?;
    Ok(std::iter::once(&outline.boundary)
        .chain(&outline.holes)
        .map(|ring| Float64Array::from(flatten(ring).as_slice()))
        .collect())
}

#[wasm_bindgen(js_name = withHeightProfile)]
pub fn with_height_profile(member: JsValue, profile: JsValue) -> Result<JsValue, JsError> {
    let profile = read::<HeightProfile>(profile)?;
    let shaped = read::<Member>(member)?.with_height_profile(profile)?;
    Ok(serde_wasm_bindgen::to_value(&shaped)?)
}

#[wasm_bindgen(js_name = structureCost)]
pub fn structure_cost(structure: JsValue, site: JsValue, width: f64) -> Result<f64, JsError> {
    Ok(bh_model::structure_cost(
        &read::<Structure>(structure)?,
        &read::<Site>(site)?,
        width,
    )?)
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

/// A structure under its own weight: `AnalysisMesh` and `AnalysisResult` in
/// `app/src/engine/types.ts`. Each getter copies.
#[wasm_bindgen]
pub struct OwnWeight {
    mesh: AnalysisMesh,
    result: AnalysisResult,
}

#[wasm_bindgen]
impl OwnWeight {
    #[wasm_bindgen(constructor)]
    pub fn new(structure: JsValue, site: JsValue, width: f64) -> Result<OwnWeight, JsValue> {
        let (structure, site): (Structure, Site) = (read(structure)?, read(site)?);
        let analysis = bh_sim::Analysis::new(&structure, &site, width).map_err(AnalysisProblem)?;
        Ok(Self {
            mesh: analysis.mesh(),
            result: analysis.under_own_weight(),
        })
    }

    #[wasm_bindgen(getter)]
    pub fn nodes(&self) -> Float64Array {
        Float64Array::from(self.mesh.nodes.as_flattened())
    }

    #[wasm_bindgen(getter)]
    pub fn triangles(&self) -> Uint32Array {
        let indices: Vec<u32> = (self.mesh.triangles.as_flattened().iter())
            .map(|&node| node as u32)
            .collect();
        Uint32Array::from(indices.as_slice())
    }

    #[wasm_bindgen(getter)]
    pub fn stress(&self) -> Float32Array {
        let stress: Vec<f32> = self.result.stress.iter().map(|&s| s as f32).collect();
        Float32Array::from(stress.as_slice())
    }

    #[wasm_bindgen(getter)]
    pub fn displacements(&self) -> Float64Array {
        Float64Array::from(self.result.displacements.as_flattened())
    }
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
