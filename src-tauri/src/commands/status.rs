//! `get_status` command.

use crate::state::{StatusState, WorkerStatus};
use tauri::State;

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
