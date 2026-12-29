//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use bh_model::{HeightProfile, Member, Point, Site, Structure, TestLoad};
use bh_sim::{Analysis, AnalysisMesh, Loaded};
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
pub fn structure_cost(structure: JsValue, width: f64) -> Result<f64, JsError> {
    Ok(bh_model::structure_cost(
        &read::<Structure>(structure)?,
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
    ) -> Result<LoadableStructure, JsValue> {
        let (structure, site): (Structure, Site) = (read(structure)?, read(site)?);
        let analysis = Analysis::new(&structure, &site, width).map_err(AnalysisProblem)?;
        let mesh = analysis.mesh();
        let sag = (analysis.under_own_weight().displacements.iter())
            .map(|[x, y]| x.hypot(*y))
            .fold(0.0, f64::max);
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
        let indices: Vec<u32> = (self.mesh.triangles.as_flattened().iter())
            .map(|&node| node as u32)
            .collect();
        Uint32Array::from(indices.as_slice())
    }
}

/// `AnalysisResult` in `app/src/engine/types.ts`, and where the loads stand. Getters copy.
#[wasm_bindgen]
pub struct LoadedStructure(Loaded);

#[wasm_bindgen]
impl LoadedStructure {
    #[wasm_bindgen(getter)]
    pub fn stress(&self) -> Float32Array {
        let stress: Vec<f32> = self.0.result.stress.iter().map(|&s| s as f32).collect();
        Float32Array::from(stress.as_slice())
    }

    #[wasm_bindgen(getter)]
    pub fn displacements(&self) -> Float64Array {
        Float64Array::from(self.0.result.displacements.as_flattened())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outlines_are_flattened_x_first() {
        let points = [Point { x: 1.0, y: 2.0 }, Point { x: 3.0, y: 4.0 }];
        assert_eq!(flatten(&points), [1.0, 2.0, 3.0, 4.0]);
    }
}
