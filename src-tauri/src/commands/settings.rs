//! `load_settings` / `save_settings`.

use crate::settings::{
	load_api_key, save_api_key, settings_path, StoredSettings, StoredTranslationConfig,
};
use crate::types::{AppSettings, TranslationConfig, DEFAULT_CAPTURE_SHORTCUT};
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

/// `load_settings`: read `app_config_dir/settings.json` + keychain `apiKey`.
///
/// Tolerant `StoredSettings::default`; `translationConfig` optional; provider empty→`local`;
/// endpoint empty→`https://api.openai.com/v1`; model empty→`gpt-4o-mini`; `apiKey` loaded
/// for provider; non-secret fields from file; `Could not resolve settings path`. Never reads key from file.
#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<AppSettings, String> {
	let path = settings_path(&app)?;
	let stored: StoredSettings = std::fs::read_to_string(path)
		.ok()
		.and_then(|text| serde_json::from_str(&text).ok())
		.unwrap_or_default();
	let defaults = TranslationConfig::default();
	let saved: StoredTranslationConfig = stored.translation_config.unwrap_or_default();
	let provider = if saved.provider.is_empty() {
		defaults.provider
	} else {
		saved.provider
	};
	// Ignore any unknown edge that might come from an older/hand-edited file.
	let dock = stored
		.dock
		.filter(|edge| matches!(edge.as_str(), "left" | "right" | "top" | "bottom"))
		.unwrap_or_else(|| "none".to_owned());
	Ok(AppSettings {
		source_language: stored.source_language,
		target_language: stored.target_language,
		live_mode: stored.live_mode,
		dock,
		// Missing field (older file) means the default; `Some("")` keeps the
		// user's explicit disable.
		shortcut: stored
			.shortcut
			.unwrap_or_else(|| DEFAULT_CAPTURE_SHORTCUT.to_owned()),
		// Unknown/missing values (older or hand-edited files) mean `auto`.
		ocr_engine: stored
			.ocr_engine
			.filter(|engine| matches!(engine.as_str(), "auto" | "windows" | "builtin"))
			.unwrap_or_else(|| crate::types::default_ocr_engine()),
		// Per-language overrides: keep only known engine values.
		ocr_engine_by_language: stored
			.ocr_engine_by_language
			.unwrap_or_default()
			.into_iter()
			.filter(|(_, engine)| matches!(engine.as_str(), "auto" | "windows" | "builtin"))
			.collect(),
		theme: stored
			.theme
			.filter(|t| matches!(t.as_str(), "system" | "dark" | "light"))
			.unwrap_or_else(crate::types::default_theme),
		overlay_opacity: stored
			.overlay_opacity
			.map(|v| v.clamp(0.5, 1.0))
			.unwrap_or_else(crate::types::default_overlay_opacity),
		overlay_font_scale: stored
			.overlay_font_scale
			.map(|v| v.clamp(0.85, 1.4))
			.unwrap_or_else(crate::types::default_overlay_font_scale),
		overlay_backdrop: stored.overlay_backdrop.unwrap_or(false),
		// Unknown/missing values mean the default channel (`alpha`).
		update_channel: stored
			.update_channel
			.filter(|c| matches!(c.as_str(), "alpha" | "beta" | "stable" | "off"))
			.unwrap_or_else(crate::types::default_update_channel),
		translation_config: TranslationConfig {
			api_key: load_api_key(&provider),
			provider,
			endpoint: if saved.endpoint.is_empty() {
				defaults.endpoint
			} else {
				saved.endpoint
			},
			model: if saved.model.is_empty() {
				defaults.model
			} else {
				saved.model
			},
		},
	})
}

/// `save_settings`: persist `StoredSettings` (no API key) pretty JSON; save keychain.
///
/// `app_config_dir`, `create_dir_all`, `Could not encode settings`, `Could not save settings`,
/// `StoredSettings::from`; `save_api_key(provider, apiKey)`; empty key deletes credential.
/// `apiKey` never in `settings.json`.
#[tauri::command]
pub fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
	let path = settings_path(&app)?;
	if let Some(parent) = path.parent() {
		std::fs::create_dir_all(parent)
			.map_err(|e| format!("Could not create settings directory: {e}"))?;
	}
	let stored = StoredSettings::from(&settings);
	let json = serde_json::to_string_pretty(&stored)
		.map_err(|e| format!("Could not encode settings: {e}"))?;
	std::fs::write(path, json).map_err(|e| format!("Could not save settings: {e}"))?;
	save_api_key(
		&settings.translation_config.provider,
		&settings.translation_config.api_key,
	)
}

/// `set_capture_shortcut`: replace the registered global capture shortcut.
///
/// Empty string unregisters all (disabled). Parses first so invalid input
/// keeps the current registration; returns the canonical accelerator string
/// the frontend persists via `save_settings`. On `Pressed` the plugin handler
/// in `app.rs` emits `capture-shortcut` to the toolbar window.
#[tauri::command]
pub fn set_capture_shortcut(app: AppHandle, shortcut: String) -> Result<String, String> {
	let shortcut = shortcut.trim();
	let parsed = if shortcut.is_empty() {
		None
	} else {
		Some(
			shortcut
				.parse::<Shortcut>()
				.map_err(|e| format!("Invalid shortcut \"{shortcut}\": {e}"))?,
		)
	};
	let global = app.global_shortcut();
	global
		.unregister_all()
		.map_err(|e| e.to_string())?;
	match parsed {
		None => Ok(String::new()),
		Some(parsed) => {
			global
				.register(parsed)
				.map_err(|e| format!("Could not register shortcut (already in use?): {e}"))?;
			Ok(parsed.into_string())
		}
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	/// The stored/default format (and the recorder's output, built from
	/// `KeyboardEvent.code`) must parse, and the canonical string must
	/// re-parse so the frontend can persist it verbatim.
	#[test]
	fn shortcut_strings_parse_and_round_trip() {
		for input in [
			DEFAULT_CAPTURE_SHORTCUT,
			"ctrl+alt+KeyC",
			"alt+F9",
			"super+shift+Digit1",
		] {
			let parsed: Shortcut = input.parse().expect(input);
			let canonical = parsed.into_string();
			canonical.parse::<Shortcut>().expect(&canonical);
		}
	}
}
