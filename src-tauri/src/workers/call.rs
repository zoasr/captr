//! NDJSON request/response protocol to worker processes.

use super::pool::Worker;
use std::io::{BufRead, Write};

/// Send one newline-terminated JSON request and read one JSON response line.
///
/// `payload` is serialized + `\n`, flushed. One response line is `trim`med and parsed.
/// `{"error": string}` returns `Err`. `Worker exited unexpectedly` if `read_line == 0`.
/// `Invalid worker response` on JSON parse failure. `Worker stdin/stdout is unavailable`
/// and IO errors are stringified. The `process` mutex is held for the entire call;
/// poisoned locks are recovered. `payload` uses camelCase keys. No `error` key check
/// on success payloads beyond `error`.
pub fn call_worker_once(
	worker: &Worker,
	payload: &serde_json::Value,
) -> Result<serde_json::Value, String> {
	let mut process = worker.process.lock().unwrap_or_else(|e| e.into_inner());
	let stdin = process
		.child
		.stdin
		.as_mut()
		.ok_or("Worker stdin is unavailable")?;
	let mut request = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
	request.push(b'\n');
	stdin.write_all(&request).map_err(|e| e.to_string())?;
	stdin.flush().map_err(|e| e.to_string())?;

	let mut line = String::new();
	if process
		.stdout
		.read_line(&mut line)
		.map_err(|e| e.to_string())?
		== 0
	{
		return Err("Worker exited unexpectedly".to_owned());
	}
	let response: serde_json::Value =
		serde_json::from_str(line.trim()).map_err(|e| format!("Invalid worker response: {e}"))?;
	if let Some(error) = response.get("error").and_then(|value| value.as_str()) {
		return Err(error.to_owned());
	}
	Ok(response)
}

/// Call a worker; restart once and retry on dead process / `Worker exited unexpectedly`.
///
/// `call_worker_once`; on `Err`, if `worker.is_dead()` or error string is exactly
/// `"Worker exited unexpectedly"`, `worker.restart()?` then retry once. Other errors
/// propagate. The translation worker exits on language-pair switch to reclaim the
/// previous model's memory; retry in a fresh process even if `try_wait` has not reaped it yet.
pub fn call_worker(
	worker: &Worker,
	payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
	match call_worker_once(worker, &payload) {
		Ok(response) => Ok(response),
		Err(error) => {
			// The translation worker exits on a language-pair switch so the OS
			// reclaims the previous model's memory; retry in a fresh process
			// even if try_wait has not reaped it yet.
			if worker.is_dead() || error == "Worker exited unexpectedly" {
				worker.restart()?;
				call_worker_once(worker, &payload)
			} else {
				Err(error)
			}
		}
	}
}
