//! `open_external_url` command: open a fixed provider key page in the OS browser.
//!
//! The webview must never navigate away from the app, and the frontend may
//! only open the allowlisted provider pages below — never arbitrary URLs.

use std::process::Command;

const ALLOWED_PREFIXES: &[&str] = &[
	"https://platform.openai.com/",
	"https://portal.libretranslate.com",
	"https://console.cloud.google.com/",
	"https://www.deepl.com/",
];

/// `open_external_url`: open `url` in the default browser if allowlisted.
///
/// JS `invoke("open_external_url",{url})`. `Result<_,String>`.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
	if !ALLOWED_PREFIXES.iter().any(|prefix| url.starts_with(prefix)) {
		return Err(format!("URL is not allowlisted: {url}"));
	}
	#[cfg(windows)]
	let mut command = {
		let mut command = Command::new("rundll32");
		command.arg("url.dll,FileProtocolHandler").arg(&url);
		command
	};
	#[cfg(target_os = "macos")]
	let mut command = {
		let mut command = Command::new("open");
		command.arg(&url);
		command
	};
	#[cfg(all(unix, not(target_os = "macos")))]
	let mut command = {
		let mut command = Command::new("xdg-open");
		command.arg(&url);
		command
	};
	command
		.spawn()
		.map(|_| ())
		.map_err(|e| format!("Could not open link: {e}"))
}
