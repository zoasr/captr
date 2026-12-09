//! Translation package commands: `install_translation_package`, `list_translation_packages`.
//!
//! Argos packages are never auto-downloaded. `install_translation_package`
//! downloads + extracts the `.argosmodel` in Rust
//! (`translation_worker::packages::install_with_progress`), then restarts the translation
//! worker. `list_translation_packages` queries `listPackages`.

use crate::translation_worker::packages;
use crate::types::InstalledPackage;
use crate::workers::{call_worker, protocol, Workers};
use tauri::{AppHandle, Emitter, State};

/// `install_translation_package`: install Argos package + restart translation worker.
///
/// JS `invoke("install_translation_package",{sourceLanguage,targetLanguage})`.
/// `spawn_blocking` around the Rust installer (index fetch, download, unzip into
/// the Argos packages root; errors surface its message). Returns the installer's
/// `Installed <src> -> <tgt>` line.
#[tauri::command]
pub async fn install_translation_package(
	app: AppHandle,
	source_language: String,
	target_language: String,
	workers: State<'_, Workers>,
) -> Result<String, String> {
	let workers = Workers::clone(&workers);
	tauri::async_runtime::spawn_blocking(move || {
		let installed = packages::install_with_progress(&source_language, &target_language, |p| {
			let _ = app.emit("install-progress", p);
		})?;
		workers.translation.restart()?;
		Ok(installed)
	})
	.await
	.map_err(|e| e.to_string())?
}

/// `list_translation_packages`: `action:"listPackages"`, parse `packages`.
///
/// `call_worker workers.translation`. `"Installer did not return a package list"`.
/// `Invalid package list`. `InstalledPackage{sourceLanguage,targetLanguage}`.
#[tauri::command]
pub fn list_translation_packages(
	workers: State<'_, Workers>,
) -> Result<Vec<InstalledPackage>, String> {
	let value = call_worker(&workers.translation, protocol::list_packages())?;
	let packages = value
		.get("packages")
		.ok_or("Installer did not return a package list")?;
	serde_json::from_value(packages.clone()).map_err(|e| format!("Invalid package list: {e}"))
}
