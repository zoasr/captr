//! `app_config_dir/settings.json` persistence for non-secret settings.
//!
//! `StoredSettings` intentionally omits `apiKey`; `AppSettings.translation_config.api_key`
//! is loaded/saved through `settings::keychain`. Missing/invalid files and empty
//! provider/endpoint/model fall back to defaults.

use crate::types::{AppSettings, TranslationConfig, DEFAULT_CAPTURE_SHORTCUT};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// On-disk translation config. API keys are deliberately not represented.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTranslationConfig {
	/// `local`, `openai`, or `libretranslate`.
	pub provider: String,
	/// Provider endpoint.
	pub endpoint: String,
	/// Model name.
	pub model: String,
}

impl Default for StoredTranslationConfig {
	fn default() -> Self {
		let defaults = TranslationConfig::default();
		Self {
			provider: defaults.provider,
			endpoint: defaults.endpoint,
			model: defaults.model,
		}
	}
}

/// On-disk settings. `translationConfig` is optional for backwards compatibility.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSettings {
	/// Source language code.
	pub source_language: String,
	/// Target language code.
	pub target_language: String,
	/// Whether live mode is enabled.
	pub live_mode: bool,
	/// Last dock edge; `None` on older settings files means floating.
	#[serde(default)]
	pub dock: Option<String>,
	/// Non-secret translation config; `None` uses defaults.
	pub translation_config: Option<StoredTranslationConfig>,
	/// Capture shortcut accelerator; `None` (older files) means the default,
	/// `Some("")` means the user disabled it.
	#[serde(default)]
	pub shortcut: Option<String>,
	/// OCR engine preference (`auto|windows|builtin`); `None` on older files
	/// means `auto` on load.
	#[serde(default)]
	pub ocr_engine: Option<String>,
	/// Per-language OCR engine overrides; `None`/absent = pure global default.
	#[serde(default)]
	pub ocr_engine_by_language: Option<std::collections::HashMap<String, String>>,
	/// UI color theme (`system|dark|light`); `None` on older files means `dark`.
	#[serde(default)]
	pub theme: Option<String>,
	/// Overlay translation card opacity (`0.5` – `1.0`).
	#[serde(default)]
	pub overlay_opacity: Option<f32>,
	/// Overlay translation font scale (`0.85` – `1.4`).
	#[serde(default)]
	pub overlay_font_scale: Option<f32>,
	/// Subtle scrim behind live translation regions.
	#[serde(default)]
	pub overlay_backdrop: Option<bool>,
	/// Update channel (`alpha|beta|stable|off`); `None` on older files means `alpha`.
	#[serde(default)]
	pub update_channel: Option<String>,
}

impl Default for StoredSettings {
	fn default() -> Self {
		let defaults = TranslationConfig::default();
		Self {
			source_language: "en".to_owned(),
			target_language: String::new(),
			live_mode: true,
			dock: Some("none".to_owned()),
			translation_config: Some(StoredTranslationConfig {
				provider: defaults.provider,
				endpoint: defaults.endpoint,
				model: defaults.model,
			}),
			shortcut: Some(DEFAULT_CAPTURE_SHORTCUT.to_owned()),
			ocr_engine: Some(crate::types::default_ocr_engine()),
			ocr_engine_by_language: None,
			theme: Some(crate::types::default_theme()),
			overlay_opacity: Some(crate::types::default_overlay_opacity()),
			overlay_font_scale: Some(crate::types::default_overlay_font_scale()),
			overlay_backdrop: Some(false),
			update_channel: Some(crate::types::default_update_channel()),
		}
	}
}

impl From<&AppSettings> for StoredSettings {
	/// Build stored settings without `api_key`. Keychain saving is handled separately.
	fn from(settings: &AppSettings) -> Self {
		Self {
			source_language: settings.source_language.clone(),
			target_language: settings.target_language.clone(),
			live_mode: settings.live_mode,
			dock: Some(settings.dock.clone()),
			translation_config: Some(StoredTranslationConfig {
				provider: settings.translation_config.provider.clone(),
				endpoint: settings.translation_config.endpoint.clone(),
				model: settings.translation_config.model.clone(),
			}),
			shortcut: Some(settings.shortcut.clone()),
			ocr_engine: Some(settings.ocr_engine.clone()),
			ocr_engine_by_language: if settings.ocr_engine_by_language.is_empty() {
				None
			} else {
				Some(settings.ocr_engine_by_language.clone())
			},
			theme: Some(settings.theme.clone()),
			overlay_opacity: Some(settings.overlay_opacity),
			overlay_font_scale: Some(settings.overlay_font_scale),
			overlay_backdrop: Some(settings.overlay_backdrop),
			update_channel: Some(settings.update_channel.clone()),
		}
	}
}

/// Resolve `app_config_dir/settings.json`.
pub fn settings_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
	app.path()
		.app_config_dir()
		.map(|dir| dir.join("settings.json"))
		.map_err(|e| format!("Could not resolve settings path: {e}"))
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn settings_file_omits_api_key() {
		let mut settings = AppSettings::default();
		settings.translation_config.api_key = "secret".to_owned();
		let json = serde_json::to_string(&StoredSettings::from(&settings)).unwrap();
		assert!(!json.contains("secret"));
		assert!(json.contains("\"provider\":\"local\""));
	}

	#[test]
	fn dock_round_trips_and_older_files_default_to_floating() {
		let mut settings = AppSettings::default();
		settings.dock = "left".to_owned();
		let json = serde_json::to_string(&StoredSettings::from(&settings)).unwrap();
		let stored: StoredSettings = serde_json::from_str(&json).unwrap();
		assert_eq!(stored.dock.as_deref(), Some("left"));

		let old: StoredSettings = serde_json::from_str(
			r#"{"sourceLanguage":"en","targetLanguage":"","liveMode":true}"#,
		)
		.unwrap();
		assert_eq!(old.dock, None);
		// Older files have no shortcut key: `None` resolves to the default on load.
		assert_eq!(old.shortcut, None);
		let mut settings = AppSettings::default();
		settings.shortcut = "ctrl+alt+KeyC".to_owned();
		let json = serde_json::to_string(&StoredSettings::from(&settings)).unwrap();
		let stored: StoredSettings = serde_json::from_str(&json).unwrap();
		assert_eq!(stored.shortcut.as_deref(), Some("ctrl+alt+KeyC"));
	}
}
