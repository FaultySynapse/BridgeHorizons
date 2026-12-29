//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use bh_model::{Member, Structure};
use js_sys::Float64Array;
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

fn read<T: DeserializeOwned>(value: JsValue) -> Result<T, JsError> {
    serde_wasm_bindgen::from_value(value).map_err(JsError::from)
}

/// Flat `x, y` pairs, copied out of WebAssembly memory so a worker can transfer them.
#[wasm_bindgen(js_name = memberOutline)]
pub fn member_outline(member: JsValue) -> Result<Float64Array, JsError> {
    let outline = read::<Member>(member)?.outline()?;
    let flat: Vec<f64> = outline.iter().flat_map(|p| [p.x, p.y]).collect();
    Ok(Float64Array::from(flat.as_slice()))
}

#[wasm_bindgen(js_name = structureCost)]
pub fn structure_cost(structure: JsValue, width: f64) -> Result<f64, JsError> {
    Ok(bh_model::structure_cost(
        &read::<Structure>(structure)?,
        width,
    )?)
}
