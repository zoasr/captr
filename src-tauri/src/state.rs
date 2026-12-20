//! Tauri-managed state and `worker-status` event plumbing.
//!
//! `SessionState`, `ImageState`, `LiveState`, and `StatusState` are registered with
//! `app.manage`. Lock poisoning is tolerated in `set_status` / `get_status`;
//! command-specific locks return `Result` where the original code did.

use crate::types::OverlaySession;
use image::DynamicImage;
use serde::Serialize;
use std::sync::{
	atomic::{AtomicBool, AtomicU64, Ordering},
	Arc, Mutex,
};
use tauri::{AppHandle, Emitter};

/// Live-loop poll interval in milliseconds.
pub const LIVE_INTERVAL_MS: u64 = 350;

/// Active overlay session, protected by a mutex.
#[derive(Default)]
pub struct SessionState(pub Mutex<Option<OverlaySession>>);

/// Last captured primary-monitor image for `run_ocr`, protected by a mutex.
#[derive(Default)]
pub struct ImageState(pub Mutex<Option<DynamicImage>>);

/// Monotonic generation counter for cancelling stale live loops, plus a
/// pause flag the loop polls between frames.
///
/// `start_selection`, `start_live`, and `end_overlay` call `begin`; a live loop
/// exits when `is_current(generation)` becomes false. `begin` also clears
/// pause, so a restarted session never starts silently paused.
#[derive(Clone, Default)]
pub struct LiveState(pub Arc<AtomicU64>, pub Arc<AtomicBool>);

impl LiveState {
	/// Start a new live generation and cancel any previous live loop.
	///
	/// Returns the new generation token. `Ordering::SeqCst`.
	pub fn begin(&self) -> u64 {
		self.1.store(false, Ordering::SeqCst);
		self.0.fetch_add(1, Ordering::SeqCst) + 1
	}

	/// Return true if `generation` is still the active live generation.
	pub fn is_current(&self, generation: u64) -> bool {
		self.0.load(Ordering::SeqCst) == generation
	}

	/// Return true while the live loop is paused by the user.
	pub fn is_paused(&self) -> bool {
		self.1.load(Ordering::SeqCst)
	}

	/// Pause or resume the live loop (checked between frames).
	pub fn set_paused(&self, paused: bool) {
		self.1.store(paused, Ordering::SeqCst);
	}
}

/// Per-worker status snapshot.
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkerState {
	/// `starting`, `warming`, `ready`, `busy`, `error`, `cold`, etc.
	pub status: String,
	/// Human-readable status detail.
	pub detail: String,
}

/// OCR + translation status returned by `get_status` and emitted as `worker-status`.
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkerStatus {
	/// Native OCR worker status.
	pub ocr: WorkerState,
	/// Translation worker status.
	pub translation: WorkerState,
}

/// Shared worker-status state, protected by a mutex inside an `Arc`.
#[derive(Clone, Default)]
pub struct StatusState(pub Arc<Mutex<WorkerStatus>>);

/// Update one worker's status and emit a `worker-status` snapshot.
///
/// `ocr=true` updates `WorkerStatus.ocr`, otherwise `WorkerStatus.translation`.
/// Poisoned locks are recovered with `into_inner`. Emitting is best-effort.
pub fn set_status(app: &AppHandle, state: &StatusState, ocr: bool, status: &str, detail: &str) {
	let mut guard = state.0.lock().unwrap_or_else(|error| error.into_inner());
	let target = if ocr {
		&mut guard.ocr
	} else {
		&mut guard.translation
	};
	*target = WorkerState {
		status: status.to_owned(),
		detail: detail.to_owned(),
	};
	let snapshot = guard.clone();
	drop(guard);
	let _ = app.emit("worker-status", snapshot);
}
