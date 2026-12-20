//! Tauri commands. Command names are stable; modules are internal.
//!
//! `tauri::generate_handler![commands::selection::start_selection, …]`. Commands are
//! thin: typed args, `State`, call `capture`/`workers`/`settings`/`live`, `set_status`,
//! `tauri::async_runtime::spawn_blocking`. JS invokes camelCase args. `Result<_,String>`.
//! `AppHandle`, `State`. No `pnpm test`; `cargo test`.

pub mod live;
pub mod ocr;
pub mod open_url;
pub mod packages;
pub mod prepare;
pub mod selection;
pub mod settings;
pub mod status;
pub mod translation;
pub mod update;
