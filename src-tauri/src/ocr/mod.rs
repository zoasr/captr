//! Native OCR worker child-process mode (`ppocr-rs`).
//!
//! `captr_lib::run` dispatches `--ocr-worker` to `run_worker`. Parent
//! `workers::spawn_child_process` re-executes `current_exe --ocr-worker` for sentinel
//! `"ocr_worker.rs"`. Worker speaks newline-delimited JSON on stdin/stdout; stdout is
//! machine-only; logs go to stderr (`[ocr]`). Actions `warm` + `ocr`. `warm` → `{"ok":true}`;
//! unknown → `{"error":"Unknown OCR action: …"}`; invalid request → `{"error":"Invalid request: …"}`;
//! handler errors → `{"error":…}` without exiting. `ort::configure` resolves the ONNX
//! Runtime shared library before first use; init failures are reported on every
//! request instead of killing the worker. Output `imageWidth`,`imageHeight`,`blocks`
//! camelCase; `id`,`text`,`confidence`,`polygon`; fresh `uuid::Uuid` ids. See `docs/IMPLEMENTATION_PLAN.md` M2.

pub mod dictionary;
pub mod download;
pub mod engine;
pub mod models;
pub mod ort;
pub mod protocol;
#[cfg(windows)]
pub mod winocr;

pub use engine::EngineState;
pub use protocol::Request;

use serde_json::json;
use std::io::{self, BufRead, Write};

/// Initialize `ort` and the engine. `ort` panics on a missing/failed native
/// library, so convert that into a normal error the caller can display.
fn initialize() -> Result<EngineState, String> {
	// WinRT (Windows OCR) requires COM; MTA matches the agile engine objects.
	// Already-initialized with another apartment is fine too, hence ignoring Err.
	#[cfg(windows)]
	unsafe {
		let _ = windows::Win32::System::Com::CoInitializeEx(
			None,
			windows::Win32::System::Com::COINIT_MULTITHREADED,
		);
	}
	ort::configure()?;
	std::panic::catch_unwind(std::panic::AssertUnwindSafe(EngineState::new))
		.unwrap_or_else(|_| Err("ONNX Runtime initialization panicked".to_owned()))
}

/// Run native OCR worker loop on stdin/stdout.
///
/// `ort::configure` + `EngineState::new`; skip blank lines;
/// `serde_json::from_str::<Request>`; `state.handle`; `json!({"error":...})`;
/// `writeln!`+`flush`; break on stdin error, `read_line` EOF is not here, stdout
/// write/flush error. Initialization errors are returned for every request so
/// the worker stays alive and the parent sees the reason (no silent EOF).
pub fn run_worker() {
	let mut state = match initialize() {
		Ok(state) => Ok(state),
		Err(error) => {
			eprintln!("[ocr] initialization failed: {error}");
			Err(error)
		}
	};
	let stdin = io::stdin();
	let stdout = io::stdout();
	let mut output = stdout.lock();
	for line in stdin.lock().lines() {
		let line = match line {
			Ok(line) => line,
			Err(error) => {
				eprintln!("[ocr] stdin error: {error}");
				break;
			}
		};
		if line.trim().is_empty() {
			continue;
		}
		let response = match &mut state {
			Err(error) => json!({ "error": error }),
			Ok(state) => match serde_json::from_str::<Request>(&line) {
				Ok(request) => {
					// A panic inside `ort` must not silently kill the worker.
					match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| state.handle(request))) {
						Ok(Ok(value)) => value,
						Ok(Err(error)) => json!({ "error": error }),
						Err(_) => json!({ "error": "OCR inference panicked" }),
					}
				}
				Err(error) => json!({ "error": format!("Invalid request: {error}") }),
			},
		};
		if writeln!(output, "{response}").is_err() || output.flush().is_err() {
			break;
		}
	}
}
