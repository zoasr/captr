//! `get_status` command.

use crate::state::{StatusState, WorkerStatus};
use tauri::State;

/// `left_button_down`: whether the left mouse button is currently pressed.
/// The native window-drag loop on Windows swallows `pointerup`, so the
/// toolbar polls this to learn the drag ended (no drag-ended event exists).
/// Non-Windows: always `true` — there `pointerup` is delivered normally and
/// ends the drag, so the poller must never fire.
#[tauri::command]
pub fn left_button_down() -> bool {
	#[cfg(windows)]
	{
		use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
		// SAFETY: plain key-state query, no pointers involved.
		unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0 }
	}
	#[cfg(not(windows))]
	{
		true
	}
}

/// `get_status`: clone `WorkerStatus`. Poisoned lock recovered `into_inner`.
/// `worker-status` event also emitted by `set_status`.
#[tauri::command]
pub fn get_status(state: State<'_, StatusState>) -> WorkerStatus {
	state
		.inner()
		.0
		.lock()
		.unwrap_or_else(|error| error.into_inner())
		.clone()
}
