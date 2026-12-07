//! `Worker` and `Workers`: shared child-process handles.

use super::process::{spawn_child_process, ChildProcess};
use crate::state::{set_status, StatusState};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

/// One worker child process plus restart metadata.
#[derive(Clone)]
pub struct Worker {
	/// Serialized child process; `Mutex` makes calls mutually exclusive.
	pub process: Arc<Mutex<ChildProcess>>,
	/// Original script/sentinel passed to `spawn_child_process`; used by `restart`.
	pub script: String,
	/// App handle for `worker-status` events on restart.
	pub app: AppHandle,
	/// `StatusState` to update on `cold`. Note app construction currently passes a local `StatusState`.
	pub status: StatusState,
	/// `true` updates `WorkerStatus.ocr`, `false` updates `WorkerStatus.translation`.
	pub is_ocr: bool,
}

/// Native OCR worker + native translation worker.
#[derive(Clone)]
pub struct Workers {
	/// Native `ppocr-rs` OCR worker (`"ocr_worker.rs"` sentinel, current exe `--ocr-worker`).
	pub ocr: Worker,
	/// Native translation worker (`"translation_worker.rs"` sentinel, current exe `--translation-worker`).
	pub translation: Worker,
}

impl Worker {
	/// Kill and reap the child. Best-effort; ignores kill/wait errors.
	pub fn shutdown(&self) {
		let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
		let _ = process.child.kill();
		let _ = process.child.wait();
	}

	/// Return true if `try_wait` says exited or cannot be queried. Poisoned locks are recovered.
	pub fn is_dead(&self) -> bool {
		let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
		process
			.child
			.try_wait()
			.map_or(true, |status| status.is_some())
	}

	/// Emit `worker-status` `cold` `"Worker exited — restarting and reloading models"`, respawn, replace child.
	///
	/// Used after a worker exits, on dead-process retry, after `install_translation_package`,
	/// and by `call_worker`. The translation worker may exit on language-pair switch to reclaim memory;
	/// callers retry in a fresh process. `spawn_child_process` errors are returned.
	pub fn restart(&self) -> Result<(), String> {
		set_status(
			&self.app,
			&self.status,
			self.is_ocr,
			"cold",
			"Worker exited — restarting and reloading models",
		);
		let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
		*process = spawn_child_process(&self.script)?;
		Ok(())
	}
}

impl Workers {
	/// Shut down OCR and translation workers. `app.exit(0)` calls this on tray `quit`.
	pub fn shutdown(&self) {
		self.ocr.shutdown();
		self.translation.shutdown();
	}
}

/// Construct a `Worker`: spawn child, store `script`, `app`, `status`, `is_ocr`.
pub fn spawn_worker(
	script: &str,
	app: &AppHandle,
	status: &StatusState,
	is_ocr: bool,
) -> Result<Worker, String> {
	Ok(Worker {
		process: Arc::new(Mutex::new(spawn_child_process(script)?)),
		script: script.to_owned(),
		app: app.clone(),
		status: status.clone(),
		is_ocr,
	})
}
