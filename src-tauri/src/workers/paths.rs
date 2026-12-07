//! Worker spawn sentinels/args. Both workers are native now: the host re-executes
//! `current_exe` with `--ocr-worker` / `--translation-worker` (see `app::run`).
//! The `*_SENTINEL` strings are internal spawn keys (existing `Worker.script`
//! identity for restart), not files.

/// Native OCR worker sentinel: re-execute `current_exe --ocr-worker`.
pub const OCR_WORKER_SENTINEL: &str = "ocr_worker.rs";
/// CLI arg for native OCR worker mode in `captr_lib::run`.
pub const OCR_WORKER_ARG: &str = "--ocr-worker";
/// Native translation worker sentinel: re-execute `current_exe --translation-worker`.
pub const TRANSLATION_WORKER_SENTINEL: &str = "translation_worker.rs";
/// CLI arg for native translation worker mode in `captr_lib::run`.
pub const TRANSLATION_WORKER_ARG: &str = "--translation-worker";
