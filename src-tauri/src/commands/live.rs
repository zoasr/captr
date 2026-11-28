//! `start_live` command.

use crate::state::{LiveState, SessionState, StatusState};
use crate::types::Rect;
use crate::workers::Workers;
use tauri::{AppHandle, Emitter, Manager, State};

/// `start_live`: start live OCR+translation for `rect`.
///
/// JS `invoke("start_live",{rect})`. `rect` physical px primary-monitor screenshot.
/// `live_state.begin`; set `OverlaySession.rect=Some`, `live=true`; `"No overlay session is active"`.
/// overlay `set_ignore_cursor_events(true)`; `main` `show`; `live-started`; spawn `run_live_loop`.
/// `status`,`workers`,`live_state` cloned for thread. `LIVE_INTERVAL_MS`. `live-update`/`live-error`.
#[tauri::command]
pub fn start_live(
	app: AppHandle,
	state: State<'_, SessionState>,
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
	if let Some(overlay) = app.get_webview_window("overlay") {
		overlay
			.set_ignore_cursor_events(true)
			.map_err(|e| e.to_string())?;
	}
	if let Some(toolbar) = app.get_webview_window("main") {
		let _ = toolbar.show();
	}
	app.emit("live-started", session.clone())
		.map_err(|e| e.to_string())?;
	let status = StatusState::clone(&status);
	let workers = Workers::clone(&workers);
	let live_state = LiveState::clone(&live_state);
	std::thread::spawn(move || {
		crate::live::run_live_loop(app, status, workers, live_state, generation, session);
	});
	Ok(())
}
