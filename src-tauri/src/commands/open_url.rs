//! `open_external_url` command: open a fixed provider key page in the OS browser.
//!
//! The webview must never navigate away from the app, and the frontend may
//! only open the allowlisted provider pages below — never arbitrary URLs.

use std::process::Command;

const ALLOWED_PREFIXES: &[&str] = &[
	// Windows Settings deep link for installing OCR language packs
	// (Time & language > Language & region); opened via FileProtocolHandler.
	"ms-settings:regionlanguage",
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

/// `install_ocr_pack`: install the Windows OCR language pack for a Captr
/// language code via an elevated (UAC) PowerShell `Add-WindowsCapability`.
/// The capability name comes only from the internal `winocr::tag_for` map —
/// never from caller input — and the script is passed `-EncodedCommand`
/// (UTF-16LE base64) so no quoting/injection issues arise. Returns a
/// user-facing message; errors carry manual-install instructions.
#[tauri::command]
pub fn install_ocr_pack(language: String) -> Result<String, String> {
	#[cfg(not(windows))]
	{
		let _ = &language;
		Err("Windows OCR language packs can only be installed on Windows.".to_owned())
	}
	#[cfg(windows)]
	{
		use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
		unsafe {
			let _ = windows::Win32::System::Com::CoInitializeEx(
				None,
				windows::Win32::System::Com::COINIT_MULTITHREADED,
			);
		}
		let tag = crate::ocr::winocr::tag_for(&language);
		if tag.is_empty() {
			return Err(format!(
				"No Windows OCR pack is known for language {language}. Choose Built-in OCR in Options for this language."
			));
		}
		if crate::ocr::winocr::create(&language).is_some() {
			return Ok(format!(
				"Windows OCR pack for {language} ({tag}) is already installed."
			));
		}
		// Basic must land before OCR (OCR capability depends on it).
		let script = format!(
			"Add-WindowsCapability -Online -Name Language.Basic~~~{tag}~0.0.1.0; \
			 Add-WindowsCapability -Online -Name Language.OCR~~~{tag}~0.0.1.0"
		);
		let utf16: Vec<u8> = script
			.encode_utf16()
			.flat_map(u16::to_le_bytes)
			.collect();
		let encoded = BASE64.encode(utf16);
		let elevated = format!(
			"Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-EncodedCommand','{encoded}'"
		);
		let output = Command::new("powershell")
			.args(["-NoProfile", "-Command", &elevated])
			.output()
			.map_err(|e| format!("Could not start the elevated installer: {e}"))?;
		let _ = output;
		if crate::ocr::winocr::create(&language).is_some() {
			Ok(format!(
				"Installed the Windows OCR pack for {language} ({tag})."
			))
		} else {
			Err(format!(
				"Windows OCR pack for {language} ({tag}) was not installed. Install it via Settings > Time & language > Language & region — or choose Auto/Built-in OCR in Options."
			))
		}
	}
}
