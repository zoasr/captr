//! Native OCR worker child-process mode (`ppocr-rs`).
//!
//! `screen_translator_lib::run` dispatches `--ocr-worker` to `run_worker`. Parent
//! `workers::spawn_child_process` re-executes `current_exe --ocr-worker` for sentinel
//! `"ocr_worker.rs"`. Worker speaks newline-delimited JSON on stdin/stdout; stdout is
//! machine-only; logs go to stderr (`[ocr]`). Actions `warm` + `ocr`. `warm` → `{"ok":true}`;
//! unknown → `{"error":"Unknown OCR action: …"}`; invalid request → `{"error":"Invalid request: …"}`;
//! handler errors → `{"error":…}` without exiting. `EngineState::new` failure prints
//! `[ocr] model initialization failed` and returns. Output `imageWidth`,`imageHeight`,`blocks`
//! camelCase; `id`,`text`,`confidence`,`polygon`; fresh `uuid::Uuid` ids. See `docs/IMPLEMENTATION_PLAN.md` M2.

pub mod dictionary;
pub mod download;
pub mod engine;
pub mod models;
pub mod protocol;

pub use engine::EngineState;
pub use protocol::Request;

use serde_json::json;
use std::io::{self, BufRead, Write};

/// Run native OCR worker loop on stdin/stdout.
///
/// `EngineState::new`; skip blank lines; `serde_json::from_str::<Request>`;
/// `state.handle`; `json!({"error":...})`; `writeln!`+`flush`; break on stdin error,
/// `read_line` EOF is not here, stdout write/flush error. `std::io::stdin().lock()`.
pub fn run_worker() {
	let mut state = match EngineState::new() {
		Ok(state) => state,
		Err(error) => {
			eprintln!("[ocr] model initialization failed: {error}");
			return;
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
		let response = match serde_json::from_str::<Request>(&line) {
			Ok(request) => state
				.handle(request)
				.unwrap_or_else(|error| json!({ "error": error })),
			Err(error) => json!({ "error": format!("Invalid request: {error}") }),
		};
		if writeln!(output, "{response}").is_err() || output.flush().is_err() {
			break;
		}
	}
}
