//! Parent-side worker process management for Rust worker processes.
//!
//! Workers speak newline-delimited JSON on stdin/stdout. stdout is machine-only;
//! child stderr is forwarded to `eprintln!("[name] …")`. `Worker` owns one
//! `Arc<Mutex<ChildProcess>>`, serializes requests, supports `restart`, and
//! restarts once on dead-process/`Worker exited unexpectedly`. `Workers` owns
//! `ocr` + `translation`; `Workers::shutdown` kills and waits both.
//!
//! Native OCR `script == "ocr_worker.rs"` spawns `current_exe --ocr-worker`.
//! Python scripts spawn `python_executable` + `CARGO_MANIFEST_DIR/../workers/<script>`;
//! `translation_worker.py` is currently the only Python worker. `SCREEN_TRANSLATOR_PYTHON`
//! overrides Python. `CARGO_MANIFEST_DIR/../workers` and `CARGO_MANIFEST_DIR/../scripts`
//! path relationships are preserved.

pub mod call;
pub mod paths;
pub mod pool;
pub mod process;
pub mod protocol;
pub mod python;
pub mod warm;

pub use call::call_worker;
pub use pool::{spawn_worker, Worker, Workers};
// `spawn_child_process` and `ChildProcess` live in `workers::process`.
pub use python::python_executable;
pub use warm::warm_workers;
