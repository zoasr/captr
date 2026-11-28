//! `run_translation` command.

use crate::state::{set_status, StatusState};
use crate::translation::translate_blocks;
use crate::types::{OcrBlock, TranslationConfig, TranslationResult};
use crate::workers::Workers;
use tauri::{AppHandle, State};

/// `run_translation`: translate `blocks`.
///
/// JS `invoke("run_translation",{blocks,sourceLanguage,targetLanguage,translationConfig})`.
/// `set_status` translation `busy "Translating N block(s)"`, `ready "{src} → {dst} loaded"`, `error`.
/// `spawn_blocking translate_blocks`. `Translation task failed`. `translationConfig` provider/key.
#[tauri::command]
pub async fn run_translation(
	app: AppHandle,
	blocks: Vec<OcrBlock>,
	source_language: String,
	target_language: String,
	translation_config: TranslationConfig,
	workers: State<'_, Workers>,
	status: State<'_, StatusState>,
) -> Result<TranslationResult, String> {
	let detail = format!("Translating {} block(s)", blocks.len());
	let ready_detail = format!("{source_language} → {target_language} loaded");
	set_status(&app, &status, false, "busy", &detail);
	let workers = Workers::clone(&workers);
	let result = tauri::async_runtime::spawn_blocking(move || {
		translate_blocks(
			blocks,
			&source_language,
			&target_language,
			&translation_config,
			&workers,
		)
	})
	.await
	.map_err(|e| format!("Translation task failed: {e}"));
	match &result {
		Ok(Ok(_)) => set_status(&app, &status, false, "ready", &ready_detail),
		Ok(Err(error)) => set_status(&app, &status, false, "error", error),
		Err(error) => set_status(&app, &status, false, "error", error),
	}
	result?
}
