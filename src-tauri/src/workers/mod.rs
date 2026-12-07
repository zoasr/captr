//! Parent-side worker process management for Rust worker processes.
//!
//! Workers speak newline-delimited JSON on stdin/stdout. stdout is machine-only;
//! child stderr is forwarded to `eprintln!("[name] …")`. `Worker` owns one
//! `Arc<Mutex<ChildProcess>>`, serializes requests, supports `restart`, and
//! restarts once on dead-process/`Worker exited unexpectedly`. `Workers` owns
//! `ocr` + `translation`; `Workers::shutdown` kills and waits both.
//!
//! Both workers are native re-execs of `current_exe`: `ocr_worker.rs` sentinel
//! spawns `--ocr-worker`, `translation_worker.rs` sentinel spawns
//! `--translation-worker` (served by `crate::translation_worker`).

pub mod call;
pub mod paths;
pub mod pool;
pub mod process;
pub mod protocol;
pub mod warm;

pub use call::call_worker;
pub use pool::{spawn_worker, Worker, Workers};
// `spawn_child_process` and `ChildProcess` live in `workers::process`.
pub use warm::warm_workers;
