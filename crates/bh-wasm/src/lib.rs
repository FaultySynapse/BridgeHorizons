//! Bindings between the Rust core and the app. Keep logic in the other crates.
//!
//! The TypeScript side of this boundary is `app/src/engine/`.

use bh_model::{HeightProfile, Member, Structure};
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

fn read<T: DeserializeOwned>(value: JsValue) -> Result<T, JsError> {
    serde_wasm_bindgen::from_value(value).map_err(JsError::from)
}

#[wasm_bindgen(js_name = memberOutline)]
pub fn member_outline(member: JsValue) -> Result<JsValue, JsError> {
    let outline = read::<Member>(member)?.outline()?;
    Ok(serde_wasm_bindgen::to_value(&outline)?)
}

#[wasm_bindgen(js_name = withHeightProfile)]
pub fn with_height_profile(member: JsValue, profile: JsValue) -> Result<JsValue, JsError> {
    let member = read::<Member>(member)?.with_height_profile(read::<HeightProfile>(profile)?)?;
    Ok(serde_wasm_bindgen::to_value(&member)?)
}

#[wasm_bindgen(js_name = structureCost)]
pub fn structure_cost(structure: JsValue, width: f64) -> Result<f64, JsError> {
    Ok(bh_model::structure_cost(
        &read::<Structure>(structure)?,
        width,
    )?)
}
