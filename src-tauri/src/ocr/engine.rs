//! `EngineState`, engine construction, model key, OCR inference. ponytail: one engine at a time.

use super::models::{ensure_script_model, model_root};
use super::protocol::Request;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as Base64Engine};
use image::ImageFormat;
use ppocr_rs::{ModelPaths, OcrLite, OcrOptions};
use serde_json::{json, Value};
use std::path::Path;

// ponytail: one engine at a time; changing script drops the old ONNX sessions
// instead of accumulating engines like the Python worker's global cache did.
/// Native OCR engine state. `root`, `cjk` (`PpOcrVersion::V6Small`), `current`, `engine`.
pub struct EngineState {
	/// Model root. `model_root`.
	root: std::path::PathBuf,
	/// CJK/shared detector + recognition + dict paths. `ModelHub::ensure(PpOcrVersion::V6Small)`.
	cjk: ModelPaths,
	/// Current `model_key`; `None` until first engine. ponytail one engine.
	current: Option<&'static str>,
	/// Current `OcrLite`. Replaced on key change; drops old ONNX sessions.
	engine: Option<OcrLite>,
}

impl EngineState {
	/// `model_root`, `ModelHub::new`, `ensure(PpOcrVersion::V6Small)`. Errors stringified.
	pub fn new() -> Result<Self, String> {
		let root = model_root()?;
		let hub = ppocr_rs::ModelHub::new(root.clone());
		let cjk = hub
			.ensure(ppocr_rs::PpOcrVersion::V6Small)
			.map_err(|e| e.to_string())?;
		Ok(Self {
			root,
			cjk,
			current: None,
			engine: None,
		})
	}

	/// Build/reuse engine for `key`. `current!=key` rebuild; drops old. `"OCR model is not loaded"`.
	pub fn engine_for(&mut self, key: &'static str) -> Result<&mut OcrLite, String> {
		if self.current != Some(key) {
			let engine = self.build_engine(key)?;
			self.engine = Some(engine);
			self.current = Some(key);
		}
		self.engine
			.as_mut()
			.ok_or_else(|| "OCR model is not loaded".to_owned())
	}

	/// `key=="v6"` → CJK rec/dict; else `ensure_script_model`. `init_models_no_angle(det,rec,dict,thread_count)`.
	pub fn build_engine(&self, key: &'static str) -> Result<OcrLite, String> {
		let (recognition, dictionary) = if key == "v6" {
			(self.cjk.rec_onnx.clone(), self.cjk.dict_txt.clone())
		} else {
			ensure_script_model(&self.root, key)?
		};
		let mut engine = OcrLite::new();
		engine
			.init_models_no_angle(
				path_str(&self.cjk.det_onnx)?,
				path_str(&recognition)?,
				path_str(&dictionary)?,
				thread_count(),
			)
			.map_err(|e| e.to_string())?;
		Ok(engine)
	}

	/// `warm` → `{"ok":true}`; `ocr` → `recognize`; unknown → `"Unknown OCR action"`.
	pub fn handle(&mut self, request: Request) -> Result<Value, String> {
		if request.action == "warm" {
			self.engine_for(model_key(&request.source_language))?;
			return Ok(json!({ "ok": true }));
		}
		if request.action != "ocr" {
			return Err(format!("Unknown OCR action: {}", request.action));
		}
		recognize(
			&request,
			self.engine_for(model_key(&request.source_language))?,
		)
	}
}

/// Map source language to OCR model key.
///
/// `ar→arabic`, `ru→cyrillic`, `hi→devanagari`, `ko→korean`, else `v6`. `ponytail`.
pub fn model_key(language: &str) -> &'static str {
	match language {
		"ar" => "arabic",
		"ru" => "cyrillic",
		"hi" => "devanagari",
		"ko" => "korean",
		_ => "v6",
	}
}

/// ponytail: capped at 8 to avoid oversized ONNX pools on high-core boxes; raise if profiling warrants it.
/// `available_parallelism().min(8).unwrap_or(4)`.
pub fn thread_count() -> usize {
	std::thread::available_parallelism()
		.map(|count| count.get().min(8))
		.unwrap_or(4)
}

/// `path.to_str()`. `"Model path is not UTF-8: …"`.
pub fn path_str(path: &Path) -> Result<&str, String> {
	path.to_str()
		.ok_or_else(|| format!("Model path is not UTF-8: {}", path.display()))
}

/// OCR one PNG `imageBase64` + `rect`, produce camelCase `imageWidth/imageHeight/blocks`.
///
/// `BASE64.decode`, `image::load_from_memory_with_format(Png)`, `rect` required, clamp,
/// nonzero `"Selected rectangle is outside the captured image."`, `crop_imm.to_rgb8`.
/// `detect_with_options(50,960,0.6,0.3,1.6,false,false, OcrOptions{use_doc_orientation:false,..})`.
/// 50px padding + 960 det limit. `blocks`: `id=uuid::Uuid::new_v4`, `text`, `confidence=text_score`,
/// `polygon=box_points [x,y]`. `imageWidth`/`imageHeight` crop size.
pub fn recognize(request: &Request, engine: &mut OcrLite) -> Result<Value, String> {
	let bytes = BASE64
		.decode(&request.image_base64)
		.map_err(|e| e.to_string())?;
	let image =
		image::load_from_memory_with_format(&bytes, ImageFormat::Png).map_err(|e| e.to_string())?;
	let rect = request.rect.as_ref().ok_or("OCR request is missing rect")?;
	let x = rect.x.min(image.width());
	let y = rect.y.min(image.height());
	let width = rect.width.min(image.width() - x);
	let height = rect.height.min(image.height() - y);
	if width == 0 || height == 0 {
		return Err("Selected rectangle is outside the captured image.".to_owned());
	}
	let crop = image.crop_imm(x, y, width, height).to_rgb8();
	let result = engine
		.detect_with_options(
			&crop,
			// 50px padding keeps glyphs near the selection edge intact; 960 matches
			// PaddleOCR's det limit and cuts inference cost on full-screen crops.
			50,
			960,
			0.6,
			0.3,
			1.6,
			false,
			false,
			OcrOptions {
				use_doc_orientation: false,
				..OcrOptions::default()
			},
		)
		.map_err(|e| e.to_string())?;
	let blocks = result
		.text_blocks
		.into_iter()
		.map(|block| {
			json!({
				"id": uuid::Uuid::new_v4().to_string(),
				"text": block.text,
				"confidence": block.text_score,
				"polygon": block.box_points.into_iter()
					.map(|point| [point.x as f32, point.y as f32])
					.collect::<Vec<_>>(),
			})
		})
		.collect::<Vec<_>>();
	Ok(json!({
		"imageWidth": width,
		"imageHeight": height,
		"blocks": blocks,
	}))
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn script_models_cover_every_non_latin_language() {
		for language in ["ar", "ru", "hi", "ko"] {
			assert_ne!(model_key(language), "v6");
		}
	}
}
