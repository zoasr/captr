//! Screen Translator native core for `screen_translator_lib`.
//!
//! Tauri 2 app + native OCR worker. `main.rs` calls [`run`]. Commands live in
//! `commands`; worker process management in `workers`; native OCR worker in `ocr`;
//! shared camelCase wire types in `types`; state in `state`; capture in `capture`;
//! settings + keychain in `settings`; app-side OCR in `ocr_pipeline`; live in `live`.
//!
//! `src-tauri/src/` modules replace the former monolithic `lib.rs`. `mod ocr` is now
//! `src-tauri/src/ocr/`. No `src-tauri/gen`/`target` edits. `main.rs`, `build.rs`,
//! `Cargo.toml`, `tauri.conf.json`, `capabilities/` unchanged. `CARGO_MANIFEST_DIR/../workers`,
//! `CARGO_MANIFEST_DIR/../scripts`, `SCREEN_TRANSLATOR_PYTHON`, `SCREEN_TRANSLATOR_MODEL_DIR`,
//! `SCREEN_TRANSLATOR_ORT_DLL`, `--ocr-worker`, `worker-status`, `overlay-start`, `live-*`.
//! camelCase JSON across `src/types.ts`, serde, Python. API keys only in OS keychain.
//! `pnpm build`, `cargo test`; no `pnpm test`. See `AGENTS.md`, `docs/IMPLEMENTATION_PLAN.md`.

mod app;
mod capture;
mod commands;
#[cfg(target_os = "linux")]
mod input_region;
mod live;
mod ocr;
mod ocr_pipeline;
mod settings;
mod state;
mod translation;
mod types;
mod window;
mod workers;

pub use state::{ImageState, LiveState, SessionState, StatusState, WorkerState, WorkerStatus};
pub use types::*;
pub use workers::{Worker, Workers};

/// Run the Tauri app or native OCR worker.
///
/// `#[cfg_attr(mobile, tauri::mobile_entry_point)]`. `main` `screen_translator_lib::run()`.
///
/// `std::env::args().any(|a| a=="--ocr-worker")` → `ocr::run_worker`, return. Otherwise
/// `app::run`: manage `SessionState`,`ImageState`,`LiveState`,`StatusState`, spawn
/// `Workers`, tray + close-to-hide, `tauri::generate_handler![…]` 12 commands,
/// `tauri::generate_context!()`, `.expect("error while running Screen Translator")`.
/// `Workers::shutdown` on tray quit. Keep command names + JSON stable.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
	app::run();
}
