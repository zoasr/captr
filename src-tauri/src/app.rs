//! Tauri app construction. `lib::run` calls `app::run`.

use crate::commands;
use crate::ocr;
use crate::state::{set_status, ImageState, LiveState, SessionState, StatusState};
use crate::window;
use crate::workers::paths;
use crate::workers::{spawn_worker, Workers};
use tauri::Manager;

/// Run native OCR worker if `--ocr-worker`; else build/run Tauri app.
///
/// `tauri::Builder::default`, `setup`, `invoke_handler`, `tauri::generate_context!()`,
/// `.expect("error while running Screen Translator")`.
pub fn run() {
	// Resolve ONNX Runtime before spawning workers: children inherit the
	// `ORT_DYLIB_PATH` we set. The worker retries on its own if this fails.
	let _ = ocr::ort::configure();
	if std::env::args().any(|argument| argument == paths::OCR_WORKER_ARG) {
		ocr::run_worker();
		return;
	}
	tauri::Builder::default()
		.setup(setup)
		.invoke_handler(tauri::generate_handler![
			commands::selection::start_selection,
			commands::selection::get_session,
			commands::live::start_live,
			commands::selection::end_overlay,
			commands::status::get_status,
			commands::prepare::prepare,
			commands::ocr::run_ocr,
			commands::translation::run_translation,
			commands::packages::install_translation_package,
			commands::packages::list_translation_packages,
			commands::settings::load_settings,
			commands::settings::save_settings
		])
		.run(tauri::generate_context!())
		.expect("error while running Screen Translator");
}

/// Tauri `setup`.
///
/// `app.manage(SessionState,ImageState,LiveState,StatusState)`. `set_status` `starting`.
/// `spawn_worker("ocr_worker.rs",is_ocr=true)`, `spawn_worker("translation_worker.py",false)`.
/// `app.manage(workers.clone())`. `window::install_tray`, `window::hide_on_close`.
/// Note original `app.manage(StatusState::default())` + separate local `StatusState`;
/// `Worker.status` uses local; commands use managed. No overlay click-through at startup
/// (Linux GTK not realized; see `window` + commands).
pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
	app.manage(SessionState::default());
	app.manage(ImageState::default());
	app.manage(LiveState::default());
	app.manage(StatusState::default());
	let handle = app.handle().clone();
	let status = StatusState::default();
	set_status(&handle, &status, true, "starting", "Starting OCR worker");
	set_status(
		&handle,
		&status,
		false,
		"starting",
		"Starting translation worker",
	);
	let workers = Workers {
		ocr: spawn_worker(paths::OCR_WORKER_SENTINEL, &handle, &status, true)?,
		translation: spawn_worker(paths::TRANSLATION_WORKER_SCRIPT, &handle, &status, false)?,
	};
	app.manage(workers.clone());
	window::install_tray(app)?;
	window::hide_on_close(app);
	// Defensive: on Linux GTK may not have applied the creation-time hint yet.
	if let Some(window) = app.get_webview_window("main") {
		window::reassert_always_on_top(&window);
	}
	// The overlay starts hidden; on Linux the GTK window is not realized
	// until `show()`, so apply click-through only after `overlay.show()`
	// (see `start_selection` / `start_live` / `end_overlay`). Calling
	// `set_ignore_cursor_events` here panics inside tao on Linux.
	Ok(())
}
