//! Warm OCR + translation workers concurrently.

use super::call::call_worker;
use super::pool::Workers;
use super::protocol;
use crate::state::{set_status, StatusState};
use crate::types::TranslationConfig;
use tauri::AppHandle;

/// Warm OCR and translation workers in parallel.
///
/// `source` source language, `target` target language, `config` translation provider.
/// Two threads emit `worker-status` `warming` then `ready`/`error`. OCR `warm`
/// `{action,sourceLanguage}`; translation `warm` `{action,sourceLanguage,targetLanguage,translationConfig}`.
/// OCR ready `"OCR models loaded"`, detail `"Loading {source} OCR models"`.
/// Translation ready `"{source} → {target} loaded"`, detail `"Loading {source} → {target} translation model"`.
/// Join panic → `"OCR warm-up panicked"` / `"Translation warm-up panicked"`; worker error propagated.
pub fn warm_workers(
	app: &AppHandle,
	status: &StatusState,
	workers: &Workers,
	source: &str,
	target: &str,
	config: &TranslationConfig,
	ocr_engine: &str,
) -> Result<(), String> {
	let ocr = workers.ocr.clone();
	let translation = workers.translation.clone();
	let ocr_app = app.clone();
	let translation_app = app.clone();
	let ocr_status = status.clone();
	let translation_status = status.clone();
	let ocr_source = source.to_owned();
	let ocr_engine = ocr_engine.to_owned();
	let translation_source = source.to_owned();
	let translation_target = target.to_owned();
	let translation_config = config.clone();
	let ocr_detail = format!("Loading {source} OCR models");
	let translation_detail = format!("Loading {source} → {target} translation model");
	let translation_ready_detail = format!("{source} → {target} loaded");
	let ocr_job = std::thread::spawn(move || {
		set_status(&ocr_app, &ocr_status, true, "warming", &ocr_detail);
		let result = call_worker(&ocr, protocol::warm_ocr(&ocr_source, &ocr_engine));
		match &result {
			// Worker may attach a `note` (e.g. Windows pack missing in Auto
			// mode); surface it as the status detail instead of the generic text.
			Ok(value) => {
				let detail = value
					.get("note")
					.and_then(|v| v.as_str())
					.unwrap_or("OCR models loaded");
				set_status(&ocr_app, &ocr_status, true, "ready", detail)
			}
			Err(error) => set_status(&ocr_app, &ocr_status, true, "error", error),
		}
		result
	});
	let translation_job = std::thread::spawn(move || {
		set_status(
			&translation_app,
			&translation_status,
			false,
			"warming",
			&translation_detail,
		);
		let result = call_worker(
			&translation,
			protocol::warm_translation(
				&translation_source,
				&translation_target,
				&translation_config,
			),
		);
		match &result {
			Ok(_) => set_status(
				&translation_app,
				&translation_status,
				false,
				"ready",
				&translation_ready_detail,
			),
			Err(error) => set_status(&translation_app, &translation_status, false, "error", error),
		}
		result
	});
	ocr_job
		.join()
		.map_err(|_| "OCR warm-up panicked".to_owned())??;
	translation_job
		.join()
		.map_err(|_| "Translation warm-up panicked".to_owned())??;
	Ok(())
}
