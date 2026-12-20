//! `start_live` command.

use crate::state::{ImageState, LiveState, SessionState, StatusState};
use crate::window::{apply_click_through, reassert_always_on_top, schedule_click_through};
use crate::types::Rect;
use crate::workers::Workers;
use tauri::{AppHandle, Emitter, Manager, State};

/// `set_live_paused`: pause/resume the running live loop between frames.
/// JS `invoke("set_live_paused",{paused})`. No-op effect without a live loop;
/// `start_live`/`end_overlay` reset it via `LiveState::begin`.
#[tauri::command]
pub fn set_live_paused(live_state: State<'_, LiveState>, paused: bool) {
	live_state.set_paused(paused);
}

/// `start_live`: start live OCR+translation for `rect`.
///
/// JS `invoke("start_live",{rect})`. `rect` physical px primary-monitor screenshot.
/// `live_state.begin`; set `OverlaySession.rect=Some`, `live=true`; `"No overlay session is active"`.
/// overlay stays full-monitor (Wayland ignores programmatic window moves, so the
/// region is positioned by the frontend instead); `main` `show`; `live-started`;
/// spawn `run_live_loop`.
/// `status`,`workers`,`live_state` cloned for thread. `LIVE_INTERVAL_MS`. `live-update`/`live-error`.
#[tauri::command]
pub fn start_live(
	app: AppHandle,
	state: State<'_, SessionState>,
	image_state: State<'_, ImageState>,
	live_state: State<'_, LiveState>,
	workers: State<'_, Workers>,
	status: State<'_, StatusState>,
	rect: Rect,
) -> Result<(), String> {
	let generation = live_state.begin();
	let session = {
		let mut guard = state.inner().0.lock().map_err(|e| e.to_string())?;
		let current = guard.as_mut().ok_or("No overlay session is active")?;
		current.rect = Some(rect);
		current.live = true;
		current.clone()
	};
	// Keep the overlay full-monitor: Wayland ignores `move_()`, and the frontend
	// places chips at the exact selected percentages of the full-screen capture.
	// tao's click-through is X11-only, so on Wayland also clear the surface's
	// input region. `window` wrappers no-op on other platforms/backends.
	if let Some(overlay) = app.get_webview_window("overlay") {
		overlay
			.set_ignore_cursor_events(true)
			.map_err(|e| e.to_string())?;
		let click_overlay = overlay.clone();
		let _ = app.run_on_main_thread(move || {
			apply_click_through(&click_overlay);
			schedule_click_through(&click_overlay);
		});
	}
	if let Some(toolbar) = app.get_webview_window("main") {
		let _ = toolbar.show();
		reassert_always_on_top(&toolbar);
	}
	app.emit("live-started", session.clone())
		.map_err(|e| e.to_string())?;
	let status = StatusState::clone(&status);
	let workers = Workers::clone(&workers);
	let live_state = LiveState::clone(&live_state);
	let frozen = image_state.inner().0.lock().map_err(|e| e.to_string())?.clone();
	std::thread::spawn(move || {
		crate::live::run_live_loop(app, status, workers, live_state, generation, session, frozen);
	});
	Ok(())
}
