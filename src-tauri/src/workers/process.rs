//! Child process spawning for worker processes.

use super::paths;
use super::python::python_executable;
use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdout, Command, Stdio};

/// Spawned worker child with piped stdin and buffered stdout.
pub struct ChildProcess {
	/// Child process handle. stdin piped; stdout taken; stderr taken and forwarded.
	pub child: Child,
	/// Line reader for the worker's machine-only stdout.
	pub stdout: BufReader<ChildStdout>,
}

/// Spawn a worker child process.
///
/// `script` is either `paths::OCR_WORKER_SENTINEL` (`"ocr_worker.rs"`) or a Python
/// script name under `CARGO_MANIFEST_DIR/../workers`. Native OCR re-executes
/// `current_exe` with `--ocr-worker`; Python spawns `python_executable() script_path`.
/// stdin/stdout/stderr are piped. A detached thread forwards stderr lines as
/// `[script] line` on `eprintln!`. stdout is reserved for NDJSON. Errors:
/// `Could not resolve app executable`, `Could not start worker … Check SCREEN_TRANSLATOR_PYTHON…`,
/// `Worker stdout is unavailable`. `Worker stdin is unavailable` is reported at call time.
pub fn spawn_child_process(script: &str) -> Result<ChildProcess, String> {
	let script_path = paths::workers_dir().join(script);
	let mut command = if script == paths::OCR_WORKER_SENTINEL {
		let executable = std::env::current_exe()
			.map_err(|e| format!("Could not resolve app executable: {e}"))?;
		let mut command = Command::new(executable);
		command.arg(paths::OCR_WORKER_ARG);
		command
	} else {
		let mut command = Command::new(python_executable());
		command.arg(script_path);
		command
	};
	let mut child = command
		.stdin(Stdio::piped())
		.stdout(Stdio::piped())
		.stderr(Stdio::piped())
		.spawn()
		.map_err(|e| {
			format!(
				"Could not start worker: {e}. Check SCREEN_TRANSLATOR_PYTHON for Python workers."
			)
		})?;
	let stdout = BufReader::new(child.stdout.take().ok_or("Worker stdout is unavailable")?);
	if let Some(stderr) = child.stderr.take() {
		let name = script.to_owned();
		std::thread::spawn(move || {
			for line in BufReader::new(stderr).lines().map_while(Result::ok) {
				eprintln!("[{name}] {line}");
			}
		});
	}
	Ok(ChildProcess { child, stdout })
}
