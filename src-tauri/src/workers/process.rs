//! Child process spawning for worker processes.

use super::paths;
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
/// `script` is `paths::OCR_WORKER_SENTINEL` or `paths::TRANSLATION_WORKER_SENTINEL`;
/// both re-execute `current_exe` with their mode arg (`--ocr-worker` /
/// `--translation-worker`). stdin/stdout/stderr are piped. A detached thread
/// forwards stderr lines as `[script] line` on `eprintln!`. stdout is reserved
/// for NDJSON. Errors: `Could not resolve app executable`, `Could not start
/// worker …`, `Worker stdout is unavailable`. `Worker stdin is unavailable` is
/// reported at call time.
pub fn spawn_child_process(script: &str) -> Result<ChildProcess, String> {
	let worker_arg = match script {
		paths::OCR_WORKER_SENTINEL => paths::OCR_WORKER_ARG,
		paths::TRANSLATION_WORKER_SENTINEL => paths::TRANSLATION_WORKER_ARG,
		other => return Err(format!("Unknown worker script: {other}")),
	};
	let executable =
		std::env::current_exe().map_err(|e| format!("Could not resolve app executable: {e}"))?;
	let mut child = Command::new(executable)
		.arg(worker_arg)
		.stdin(Stdio::piped())
		.stdout(Stdio::piped())
		.stderr(Stdio::piped())
		.spawn()
		.map_err(|e| format!("Could not start worker: {e}"))?;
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
