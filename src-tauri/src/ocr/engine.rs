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
	/// Cached Windows OCR engine `(language, engine)`; `None` on non-Windows
	/// or no pack installed for the current language. Re-probed on every
	/// miss so installing a pack while the worker lives is picked up.
	#[cfg(windows)]
	win_engine: Option<(String, windows::Media::Ocr::OcrEngine)>,
	/// OCR engine preference from the latest `warm` (`auto|windows|builtin`).
	win_mode: String,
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
			#[cfg(windows)]
			win_engine: None,
			win_mode: "auto".to_owned(),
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

	/// Windows OCR engine for `language`, creating/caching on demand.
	/// `false` = no pack installed (or non-Windows), caller uses ppocr.
	#[cfg(windows)]
	fn win_engine_for(&mut self, language: &str) -> bool {
		if let Some((cached, _)) = &self.win_engine {
			if cached == language {
				return true;
			}
		}
		match super::winocr::create(language) {
			Some(engine) => {
				self.win_engine = Some((language.to_owned(), engine));
				true
			}
			None => false,
		}
	}

	/// Windows OCR result JSON for `crop`: `Ok(Some)` = recognized,
	/// `Ok(None)` = no pack installed, `Err` = pack present but recognition
	/// failed (callers surface this in Windows-only mode instead of
	/// misreporting it as a missing pack; Auto logs it and falls back).
	#[cfg(windows)]
	fn try_windows(
		&mut self,
		language: &str,
		crop: &image::RgbImage,
	) -> Result<Option<Value>, String> {
		if !self.win_engine_for(language) {
			return Ok(None);
		}
		let Some((lang, engine)) = self.win_engine.as_ref() else {
			return Ok(None);
		};
		let tag = super::winocr::tag_for(lang);
		let engine = engine.clone();
		match super::winocr::recognize(&engine, tag, crop) {
			Ok(blocks) => {
				let blocks = blocks
					.into_iter()
					.map(|b| {
						json!({
							"id": uuid::Uuid::new_v4().to_string(),
							"text": b.text,
							// WinRT exposes no confidence; 1.0 keeps downstream >=0.3 filter.
							"confidence": 1.0,
							"polygon": [[b.left, b.top], [b.right, b.top], [b.right, b.bottom], [b.left, b.bottom]],
						})
					})
					.collect::<Vec<_>>();
				Ok(Some(json!({
					"imageWidth": crop.width(),
					"imageHeight": crop.height(),
					"blocks": blocks,
				})))
			}
			Err(error) => Err(error),
		}
	}

	/// `warm` → `{"ok":true,"engine":...}`; `ocr` → `recognize`; unknown →
	/// `"Unknown OCR action"`. Warm records the engine preference, then
	/// prefers Windows OCR (no ONNX session load); `auto` falls back to
	/// ppocr with a `note` when the pack is missing, `windows` errors with
	/// install instructions instead.
	pub fn handle(&mut self, request: Request) -> Result<Value, String> {
		if request.action == "warm" {
			self.win_mode = match request.ocr_engine.as_str() {
				"windows" => "windows".to_owned(),
				"builtin" => "builtin".to_owned(),
				_ => "auto".to_owned(),
			};
			#[cfg(windows)]
			if self.win_mode != "builtin" {
				if self.win_engine_for(&request.source_language) {
					return Ok(json!({ "ok": true, "engine": "windows" }));
				}
				if self.win_mode == "windows" {
					return Err(missing_pack_message(&request.source_language));
				}
				self.engine_for(model_key(&request.source_language))?;
				return Ok(json!({
					"ok": true,
					"engine": "builtin",
					"note": missing_pack_note(&request.source_language),
				}));
			}
			#[cfg(not(windows))]
			if self.win_mode == "windows" {
				return Err("Windows OCR is only available on Windows. Choose Auto or Built-in OCR in Options.".to_owned());
			}
			self.engine_for(model_key(&request.source_language))?;
			return Ok(json!({ "ok": true, "engine": "builtin" }));
		}
		if request.action != "ocr" {
			return Err(format!("Unknown OCR action: {}", request.action));
		}
	recognize(&request, self)
	}
}

/// Windows OCR pack tag for `language` (`language` itself off Windows).
#[cfg(windows)]
fn pack_tag(language: &str) -> &'static str {
	super::winocr::tag_for(language)
}

/// Full install instructions shown when Windows-only mode has no pack.
fn missing_pack_message(language: &str) -> String {
	#[cfg(windows)]
	let tag = pack_tag(language);
	#[cfg(not(windows))]
	let tag = language;
	format!(
		"Windows OCR pack for {language} ({tag}) is not installed. Install it via Settings > Time & language > Language & region — or use Install pack / Auto / Built-in in Options."
	)
}

/// Short note shown (status detail) when Auto falls back to built-in OCR.
fn missing_pack_note(language: &str) -> String {
	#[cfg(windows)]
	let tag = pack_tag(language);
	#[cfg(not(windows))]
	let tag = language;
	format!(
		"Windows OCR pack for {tag} not installed — using built-in OCR. Install the pack in Windows Settings > Time & language > Language & region to speed up OCR."
	)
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
pub fn recognize(request: &Request, state: &mut EngineState) -> Result<Value, String> {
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
	// Windows OCR fast path (unless the user forced Built-in); ppocr below
	// is the Auto/no-pack/non-Windows fallback. Forced Windows with no
	// pack errors with install instructions instead of silently switching.
	#[cfg(windows)]
	if state.win_mode != "builtin" {
		match state.try_windows(&request.source_language, &crop) {
			Ok(Some(value)) => return Ok(value),
			Ok(None) => {
				if state.win_mode == "windows" {
					return Err(missing_pack_message(&request.source_language));
				}
			}
			Err(error) => {
				eprintln!("[ocr] windows ocr failed: {error}");
				if state.win_mode == "windows" {
					return Err(format!("Windows OCR failed: {error}"));
				}
				// Auto: fall through to ppocr below.
			}
		}
	}
	#[cfg(not(windows))]
	if state.win_mode == "windows" {
		return Err("Windows OCR is only available on Windows. Choose Auto or Built-in OCR in Options.".to_owned());
	}
	let engine = state.engine_for(model_key(&request.source_language))?;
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
