//! Native OCR worker request schema. camelCase; `Rect` shared with app `types::Rect`.

use crate::types::Rect;
use serde::Deserialize;

/// Native OCR worker request.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
	/// `"warm"` or `"ocr"`. Unknown → error.
	pub action: String,
	/// PNG image standard base64. Required for `ocr`. `""` default.
	#[serde(default)]
	pub image_base64: String,
	/// Crop rectangle; required for `ocr`. `None` default. `Rect` clamped. camelCase.
	#[serde(default)]
	pub rect: Option<Rect>,
	/// Source language. `"en"` default. `model_key`. camelCase `sourceLanguage`.
	#[serde(default = "default_language")]
	pub source_language: String,
}

/// `"en"`.
pub fn default_language() -> String {
	"en".to_owned()
}
