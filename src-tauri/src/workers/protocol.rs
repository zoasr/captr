//! Worker protocol payload builders. Keep camelCase keys in sync with Python workers and native OCR.
//!
//! Actions `warm`, `ocr`, `translate`, `listPackages`. `translationConfig` is
//! `TranslationConfig` (`provider`, `endpoint`, `apiKey`, `model`; `local|openai|libretranslate`).

use crate::types::{OcrBlock, Rect, TranslationConfig};
use serde_json::Value;

/// `{ "action": "warm", "sourceLanguage", "ocrEngine" }`.
pub fn warm_ocr(source_language: &str, ocr_engine: &str) -> Value {
	serde_json::json!({
		"action": "warm",
		"sourceLanguage": source_language,
		"ocrEngine": ocr_engine
	})
}

/// `{ "action": "warm", "sourceLanguage", "targetLanguage", "translationConfig" }`.
pub fn warm_translation(
	source_language: &str,
	target_language: &str,
	config: &TranslationConfig,
) -> Value {
	serde_json::json!({
		"action": "warm",
		"sourceLanguage": source_language,
		"targetLanguage": target_language,
		"translationConfig": config
	})
}

/// `{ "action": "ocr", "imageBase64", "rect", "sourceLanguage" }`. `rect` crop-local `Rect`.
pub fn recognize(image_base64: String, crop_rect: Rect, source_language: &str) -> Value {
	serde_json::json!({
		"action": "ocr",
		"imageBase64": image_base64,
		"rect": crop_rect,
		"sourceLanguage": source_language
	})
}

/// `{ "action": "translate", "blocks", "sourceLanguage", "targetLanguage", "translationConfig" }`.
pub fn translate(
	blocks: Vec<OcrBlock>,
	source_language: &str,
	target_language: &str,
	config: &TranslationConfig,
) -> Value {
	serde_json::json!({
		"action": "translate",
		"blocks": blocks,
		"sourceLanguage": source_language,
		"targetLanguage": target_language,
		"translationConfig": config
	})
}

/// `{ "action": "listPackages" }`. Response contains `packages`.
pub fn list_packages() -> Value {
	serde_json::json!({ "action": "listPackages" })
}
