//! `load_settings` / `save_settings`.

use crate::settings::{
	load_api_key, save_api_key, settings_path, StoredSettings, StoredTranslationConfig,
};
use crate::types::{AppSettings, TranslationConfig};
use tauri::AppHandle;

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
