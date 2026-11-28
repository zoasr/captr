//! `run_ocr` command.

use crate::ocr_pipeline::recognize;
use crate::state::{set_status, ImageState, StatusState};
use crate::types::{OcrResult, Rect};
use crate::workers::Workers;
use tauri::{AppHandle, State};

/// `run_ocr`: recognize text in `rect` on `ImageState` image.
///
/// JS `invoke("run_ocr",{rect,sourceLanguage})`. `rect` physical px. `set_status` OCR
/// `busy "Recognizing text"`, `ready "OCR models loaded"`, `error`. `"No captured image is available"`.
/// `ImageState` cloned; `spawn_blocking recognize`. `OCR task failed`. `group_ocr_blocks`.
/// `source_language` `model_key`. Returns `OcrResult`.
#[tauri::command]
pub async fn run_ocr(
	app: AppHandle,
	rect: Rect,
	source_language: String,
	workers: State<'_, Workers>,
	status: State<'_, StatusState>,
	image_state: State<'_, ImageState>,
) -> Result<OcrResult, String> {
	set_status(&app, &status, true, "busy", "Recognizing text");
	let image = image_state
		.inner()
		.0
		.lock()
		.unwrap_or_else(|error| error.into_inner())
		.clone()
		.ok_or("No captured image is available")?;
	let workers = Workers::clone(&workers);
	let result = tauri::async_runtime::spawn_blocking(move || {
		recognize(&image, rect, &source_language, &workers)
	})
	.await
	.map_err(|e| format!("OCR task failed: {e}"));
	match &result {
		Ok(Ok(_)) => set_status(&app, &status, true, "ready", "OCR models loaded"),
		Ok(Err(error)) => set_status(&app, &status, true, "error", error),
		Err(error) => set_status(&app, &status, true, "error", error),
	}
	result?
}
