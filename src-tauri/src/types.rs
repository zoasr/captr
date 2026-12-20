//! Shared wire types crossing Tauri commands and worker JSON boundaries.
//!
//! Every serde type uses `#[serde(rename_all = "camelCase")]`, matching `src/types.ts`
//! in the frontend and the Python workers. Keep field names stable; changing a field
//! name or case is a cross-layer API change.

use serde::{Deserialize, Serialize};

/// Primary-monitor screenshot returned to the overlay.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
	/// PNG image encoded as standard base64.
	pub image_base64: String,
	/// Physical screenshot width in pixels.
	pub width: u32,
	/// Physical screenshot height in pixels.
	pub height: u32,
	/// Primary-monitor origin X in physical screen pixels.
	pub monitor_x: i32,
	/// Primary-monitor origin Y in physical screen pixels.
	pub monitor_y: i32,
}

/// Translation provider settings sent with translation worker requests.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationConfig {
	/// `local`, `openai`, `libretranslate`, `mymemory`, `google-gtx`, `google-cloud`, `deepl`, or `lingva`.
	/// For `mymemory` the keychain-stored `apiKey` carries the contact email instead of a key.
	pub provider: String,
	/// Provider endpoint URL. For local Argos translation this is unused by the worker.
	pub endpoint: String,
	/// API key. Loaded from the OS keychain and passed to the worker; never persisted in `settings.json`.
	pub api_key: String,
	/// Model name for remote providers.
	pub model: String,
}

impl Default for TranslationConfig {
	fn default() -> Self {
		Self {
			provider: "local".to_owned(),
			endpoint: "https://api.openai.com/v1".to_owned(),
			api_key: String::new(),
			model: "gpt-4o-mini".to_owned(),
		}
	}
}

/// Default capture accelerator (`global-hotkey` string format; see `set_capture_shortcut`).
pub const DEFAULT_CAPTURE_SHORTCUT: &str = "ctrl+shift+KeyT";

/// User-facing application settings.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
	/// OCR/source language code.
	pub source_language: String,
	/// Translation target language code.
	pub target_language: String,
	/// Whether live mode is enabled in the UI.
	pub live_mode: bool,
	/// Last screen edge the toolbar was docked to; `none` when floating.
	#[serde(default)]
	pub dock: String,
	/// Translation provider settings, including keychain-loaded `apiKey`.
	pub translation_config: TranslationConfig,
	/// Global capture shortcut accelerator; empty disables it. Older settings
	/// files without the field resolve to `DEFAULT_CAPTURE_SHORTCUT` on load.
	#[serde(default)]
	pub shortcut: String,
	/// OCR engine preference: `auto` (Windows OCR if its language pack is
	/// installed, else built-in ppocr), `windows` (Windows OCR only; errors
	/// when the pack is missing), or `builtin` (ppocr only).
	#[serde(default = "default_ocr_engine")]
	pub ocr_engine: String,
	/// Per-source-language OCR engine overrides (`language -> auto|windows|
	/// builtin`); languages absent here use `ocr_engine` (the global default).
	#[serde(default)]
	pub ocr_engine_by_language: std::collections::HashMap<String, String>,
	/// UI color theme: `system`, `dark`, or `light`.
	#[serde(default = "default_theme")]
	pub theme: String,
	/// Overlay translation card opacity (`0.5` – `1.0`).
	#[serde(default = "default_overlay_opacity")]
	pub overlay_opacity: f32,
	/// Overlay translation font scale multiplier (`0.85` – `1.4`).
	#[serde(default = "default_overlay_font_scale")]
	pub overlay_font_scale: f32,
	/// Subtle scrim behind live translation regions for readability.
	#[serde(default)]
	pub overlay_backdrop: bool,
	/// Update release channel: `alpha`, `beta`, `stable`, or `off`.
	#[serde(default = "default_update_channel")]
	pub update_channel: String,
}

/// `"auto"` OCR engine preference (see `AppSettings::ocr_engine`).
pub fn default_ocr_engine() -> String {
	"auto".to_owned()
}

pub fn default_theme() -> String {
	"dark".to_owned()
}

pub fn default_overlay_opacity() -> f32 {
	0.85
}

/// Default update channel: `alpha` while only prereleases are published.
pub fn default_update_channel() -> String {
	"alpha".to_owned()
}

pub fn default_overlay_font_scale() -> f32 {
	1.0
}

impl Default for AppSettings {
	fn default() -> Self {
		Self {
			source_language: "en".to_owned(),
			target_language: String::new(),
			live_mode: true,
			dock: "none".to_owned(),
			translation_config: TranslationConfig::default(),
			shortcut: DEFAULT_CAPTURE_SHORTCUT.to_owned(),
			ocr_engine: default_ocr_engine(),
			ocr_engine_by_language: std::collections::HashMap::new(),
			theme: default_theme(),
			overlay_opacity: default_overlay_opacity(),
			overlay_font_scale: default_overlay_font_scale(),
			overlay_backdrop: false,
			update_channel: default_update_channel(),
		}
	}
}

/// Installed Argos translation package pair.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackage {
	/// Source language code.
	pub source_language: String,
	/// Target language code.
	pub target_language: String,
}

/// Progress of an `install_translation_package` download, emitted as
/// `install-progress`. `stage` is `"index" | "downloading" | "extracting"`;
/// byte counts/`percent` are only set for `"downloading"` (when the server
/// sends a `Content-Length`, else percent stays `null`).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
	pub stage: String,
	pub source_language: String,
	pub target_language: String,
	pub downloaded_bytes: u64,
	pub total_bytes: Option<u64>,
	pub percent: Option<u8>,
}

/// A checked update, returned by `check_for_update` and emitted as
/// `update-available`. `notes` is the release body from the manifest.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
	pub version: String,
	pub notes: String,
	pub channel: String,
}

/// Download progress for `install_pending_update`, emitted as `update-progress`.
/// `total_bytes`/`percent` are `None` when the server sends no Content-Length.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
	pub downloaded_bytes: u64,
	pub total_bytes: Option<u64>,
	pub percent: Option<u8>,
}

/// Active overlay session emitted as `overlay-start` and returned by `get_session`.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlaySession {
	/// Primary-monitor screenshot used for selection.
	pub capture: CaptureResult,
	/// OCR source language.
	pub source_language: String,
	/// Translation target language.
	pub target_language: String,
	/// Translation provider settings for this session.
	pub translation_config: TranslationConfig,
	/// Current live selection rectangle in primary-monitor physical pixels.
	pub rect: Option<Rect>,
	/// Whether live mode is active.
	pub live: bool,
}

/// Rectangle in physical pixels.
///
/// Selection rectangles are physical pixels of the primary-monitor screenshot.
/// OCR output polygons are crop-local pixels relative to this rectangle.
#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Rect {
	/// X offset in pixels.
	pub x: u32,
	/// Y offset in pixels.
	pub y: u32,
	/// Width in pixels.
	pub width: u32,
	/// Height in pixels.
	pub height: u32,
}

/// One normalized OCR text block.
#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OcrBlock {
	/// Block id. Native OCR emits fresh UUIDs per OCR call; app grouping preserves it.
	pub id: String,
	/// Recognized text.
	pub text: String,
	/// OCR confidence score.
	pub confidence: f32,
	/// Crop-local polygon points. App-side grouping rewrites this to a union rectangle.
	pub polygon: Vec<[f32; 2]>,
}

/// OCR result for a crop.
#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
	/// Crop width in pixels.
	pub image_width: u32,
	/// Crop height in pixels.
	pub image_height: u32,
	/// OCR blocks after app-side `group_ocr_blocks` when produced by this app.
	pub blocks: Vec<OcrBlock>,
}

/// Translation result for OCR blocks.
#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TranslationResult {
	/// Translations in the same order as input blocks.
	pub translations: Vec<Translation>,
}

/// Translation of one OCR block.
#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Translation {
	/// `OcrBlock.id` this translation corresponds to.
	pub block_id: String,
	/// Original OCR text.
	pub original: String,
	/// Translated text.
	pub translated: String,
	/// Source language code.
	pub source_language: String,
	/// Target language code.
	pub target_language: String,
}

/// Event payload emitted as `live-update`.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveUpdate {
	/// Recognized OCR blocks after grouping.
	pub recognized: OcrResult,
	/// Translation result for `recognized.blocks`.
	pub translated: TranslationResult,
	/// End-to-end OCR + translation latency for this frame in milliseconds.
	pub latency_ms: u128,
	/// PNG base64 crop corresponding to `recognized`.
	pub image_base64: String,
}
