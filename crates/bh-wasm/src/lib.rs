//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use bh_model::{HeightProfile, Member, Point, Structure};
use js_sys::Float64Array;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outlines_are_flattened_x_first() {
        let points = [Point { x: 1.0, y: 2.0 }, Point { x: 3.0, y: 4.0 }];
        assert_eq!(flatten(&points), [1.0, 2.0, 3.0, 4.0]);
    }
}
