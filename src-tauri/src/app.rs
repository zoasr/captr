//! Tauri app construction. `lib::run` calls `app::run`.

use crate::commands;
use crate::ocr;
use crate::state::{set_status, ImageState, LiveState, SessionState, StatusState};
use crate::window;
use crate::settings::{settings_path, StoredSettings};
use crate::types::DEFAULT_CAPTURE_SHORTCUT;
use crate::workers::paths;
use crate::workers::{spawn_worker, Workers};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Run native OCR/translation worker if `--ocr-worker`/`--translation-worker`; else build/run Tauri app.
///
/// `tauri::Builder::default`, `setup`, `invoke_handler`, `tauri::generate_context!()`,
/// `.expect("error while running Captr")`.
pub fn run() {
	// Resolve ONNX Runtime before spawning workers: children inherit the
	// `ORT_DYLIB_PATH` we set. The worker retries on its own if this fails.
	let _ = ocr::ort::configure();
	if std::env::args().any(|argument| argument == paths::OCR_WORKER_ARG) {
		ocr::run_worker();
		return;
	}
	if std::env::args().any(|argument| argument == paths::TRANSLATION_WORKER_ARG) {
		crate::translation_worker::run();
		return;
	}
	tauri::Builder::default()
		.plugin(tauri_plugin_updater::Builder::new().build())
		// Global capture shortcut: the toolbar owns the actual capture flow
		// (languages/config live in its React state), so the handler only
		// forwards the press as an event.
		.plugin(
			tauri_plugin_global_shortcut::Builder::new()
				.with_handler(|app, _shortcut, event| {
					if event.state == ShortcutState::Pressed {
						let _ = app.emit_to("main", "capture-shortcut", ());
					}
				})
				.build(),
		)
		.setup(setup)
		.invoke_handler(tauri::generate_handler![
			commands::selection::start_selection,
			commands::selection::get_session,
			commands::live::start_live,
			commands::selection::end_overlay,
			commands::selection::set_overlay_interactive,
			commands::status::get_status,
			commands::status::left_button_down,
			commands::prepare::prepare,
			commands::ocr::run_ocr,
			commands::translation::run_translation,
			commands::packages::install_translation_package,
			commands::packages::list_translation_packages,
			commands::settings::load_settings,
			commands::settings::save_settings,
			commands::settings::set_capture_shortcut,
			commands::open_url::open_external_url,
			commands::open_url::install_ocr_pack
		])
		.run(tauri::generate_context!())
		.expect("error while running Captr");
}

/// Tauri `setup`.
///
/// `app.manage(SessionState,ImageState,LiveState,StatusState)`. `set_status` `starting`.
/// `spawn_worker("ocr_worker.rs",is_ocr=true)`, `spawn_worker("translation_worker.rs",false)`.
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
	// Packaged builds bundle OCR models as resources; seed the writable model
	// cache from them before the OCR worker spawns (no-op in dev/unbundled).
	let resource_models = app
		.handle()
		.path()
		.resource_dir()
		.ok()
		.map(|dir| dir.join("models/ocr"));
	if let Some(bundled) = ocr::models::find_bundled_models(resource_models) {
		let copied = ocr::models::seed_bundled_models(&bundled);
		if copied > 0 {
			eprintln!("[captr] seeded {copied} bundled OCR model files into the model cache");
		}
	}
	let workers = Workers {
		ocr: spawn_worker(paths::OCR_WORKER_SENTINEL, &handle, &status, true)?,
		translation: spawn_worker(paths::TRANSLATION_WORKER_SENTINEL, &handle, &status, false)?,
	};
	app.manage(workers.clone());
	// Register the persisted capture shortcut (default on older files, none
	// when explicitly disabled with ""). Failure (taken by another app) is
	// silent here; the Options panel surfaces it when the user re-sets one.
	// ponytail: no startup status surfacing for a taken default combo.
	let stored_shortcut = settings_path(app.handle())
		.ok()
		.and_then(|path| std::fs::read_to_string(path).ok())
		.and_then(|text| serde_json::from_str::<StoredSettings>(&text).ok())
		.and_then(|stored| stored.shortcut)
		.unwrap_or_else(|| DEFAULT_CAPTURE_SHORTCUT.to_owned());
	if !stored_shortcut.is_empty() {
		if let Ok(parsed) = stored_shortcut.parse::<Shortcut>() {
			let _ = app.handle().global_shortcut().register(parsed);
		}
	}
	window::install_tray(app)?;
	window::hide_on_close(app);
	window::keep_controls_above_overlay(app.handle());
	// Silent update check (release builds only): download + install + restart
	// when a newer signed release exists. Failures (offline, no release yet)
	// are logged and otherwise ignored.
	#[cfg(not(debug_assertions))]
	{
		use tauri_plugin_updater::UpdaterExt;
		let updater_handle = app.handle().clone();
		tauri::async_runtime::spawn(async move {
			let updater = match updater_handle.updater() {
				Ok(updater) => updater,
				Err(e) => {
					eprintln!("[captr] updater unavailable: {e}");
					return;
				}
			};
			match updater.check().await {
				Ok(Some(update)) => {
					eprintln!("[captr] update {} available, installing", update.version);
					if let Err(e) = update
						.download_and_install(|_, _| {}, || eprintln!("[captr] update downloaded"))
						.await
					{
						eprintln!("[captr] update install failed: {e}");
						return;
					}
					updater_handle.restart();
				}
				Ok(None) => {}
				Err(e) => eprintln!("[captr] update check failed: {e}"),
			}
		});
	}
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
