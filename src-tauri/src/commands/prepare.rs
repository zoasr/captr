//! `prepare` command: warm OCR + translation.

use crate::state::StatusState;
use crate::types::TranslationConfig;
use crate::workers::{warm_workers, Workers};
use tauri::{AppHandle, State};

/// `prepare`: warm OCR + translation workers.
///
/// JS `invoke("prepare",{sourceLanguage,targetLanguage,translationConfig})`.
/// `spawn_blocking warm_workers`. `Warm-up task failed`. `worker-status`. `warm` actions.
#[tauri::command]
pub async fn prepare(
	app: AppHandle,
	source_language: String,
	target_language: String,
	translation_config: TranslationConfig,
	workers: State<'_, Workers>,
	status: State<'_, StatusState>,
) -> Result<(), String> {
	let workers = Workers::clone(&workers);
	let status = StatusState::clone(&status);
	tauri::async_runtime::spawn_blocking(move || {
		warm_workers(
			&app,
			&status,
			&workers,
			&source_language,
			&target_language,
			&translation_config,
		)
	})
	.await
	.map_err(|e| format!("Warm-up task failed: {e}"))?
}
