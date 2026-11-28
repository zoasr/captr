//! Translation package commands: `install_translation_package`, `list_translation_packages`.
//!
//! Argos packages are never auto-downloaded. `install_translation_package` runs
//! `python scripts/install_argos_package.py <source> <target>` online, then restarts
//! translation. `list_translation_packages` queries `listPackages`. Keep
//! `CARGO_MANIFEST_DIR/../scripts`, `CARGO_MANIFEST_DIR/../workers`, `SCREEN_TRANSLATOR_PYTHON`.

use crate::types::InstalledPackage;
use crate::workers::{call_worker, paths, protocol, python_executable, Workers};
use std::process::Command;
use tauri::State;

/// `install_translation_package`: install Argos package + restart translation worker.
///
/// JS `invoke("install_translation_package",{sourceLanguage,targetLanguage})`.
/// `spawn_blocking`. `CARGO_MANIFEST_DIR/../scripts/install_argos_package.py`.
/// `python_executable`. `source_language`,`target_language`. Non-success → trimmed stderr or
/// `Installer exited with status …`; `Could not run package installer`. `workers.translation.restart`.
/// Returns trimmed stdout. `Installer did not return…` not here. Offline install only; no auto-download.
#[tauri::command]
pub async fn install_translation_package(
	source_language: String,
	target_language: String,
	workers: State<'_, Workers>,
) -> Result<String, String> {
	let workers = Workers::clone(&workers);
	tauri::async_runtime::spawn_blocking(move || {
		let script = paths::install_argos_package_script();
		let output = Command::new(python_executable())
			.arg(script)
			.arg(&source_language)
			.arg(&target_language)
			.output()
			.map_err(|e| format!("Could not run package installer: {e}"))?;
		if !output.status.success() {
			let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
			return Err(if stderr.is_empty() {
				format!("Installer exited with status {}", output.status)
			} else {
				stderr
			});
		}
		workers.translation.restart()?;
		Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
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
		.cloned()
		.ok_or("Installer did not return a package list")?;
	serde_json::from_value(packages).map_err(|e| format!("Invalid package list: {e}"))
}
