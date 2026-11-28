//! Settings persistence and OS keychain access.
//!
//! `settings.json` stores non-secret settings only; translation API keys live in
//! the OS keychain via `keyring`. See `store` and `keychain`.

pub mod keychain;
pub mod store;

pub use keychain::{load_api_key, save_api_key};
pub use store::{settings_path, StoredSettings, StoredTranslationConfig};
