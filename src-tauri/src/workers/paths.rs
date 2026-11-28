//! Paths relative to the Tauri crate. Preserve `CARGO_MANIFEST_DIR/..` relationships.

use std::path::PathBuf;

/// `ocr_worker.rs` sentinel: native OCR worker re-executes `current_exe --ocr-worker`.
/// No `workers/ocr_worker.rs` file is required.
pub const OCR_WORKER_SENTINEL: &str = "ocr_worker.rs";
/// CLI arg for native OCR worker mode in `screen_translator_lib::run`.
pub const OCR_WORKER_ARG: &str = "--ocr-worker";
/// Python translation worker script name in `CARGO_MANIFEST_DIR/../workers`.
pub const TRANSLATION_WORKER_SCRIPT: &str = "translation_worker.py";

/// Repository root: `CARGO_MANIFEST_DIR/..`. Keep `workers/` and `scripts/` there.
pub fn repo_root() -> PathBuf {
	std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

/// `CARGO_MANIFEST_DIR/../workers`. Do not move `workers/`.
pub fn workers_dir() -> PathBuf {
	repo_root().join("workers")
}

/// `CARGO_MANIFEST_DIR/../scripts`.
pub fn scripts_dir() -> PathBuf {
	repo_root().join("scripts")
}

/// Argos package installer: `CARGO_MANIFEST_DIR/../scripts/install_argos_package.py`.
pub fn install_argos_package_script() -> PathBuf {
	scripts_dir().join("install_argos_package.py")
}
