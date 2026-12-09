//! Argos package storage + download, shared by the translation worker process
//! and the `install_translation_package` command. Replaces
//! the former Python install script (see docs/PACKAGING_PLAN.md Phase 1).
//!
//! Root: `$CAPTR_ARGOS_PACKAGES` override, else Tauri app-data layout
//! (`%APPDATA%\com.captr.desktop\argos\packages` on Windows — identifier must
//! match `tauri.conf.json`). Each installed pair is `<src>_<tgt>/` extracted
//! from its `.argosmodel` zip (`model/`, `sentencepiece.model`, `metadata.json`).

use crate::types::{InstalledPackage, InstallProgress};
use std::io::{self, Read, Write};
use std::path::PathBuf;

/// Argos package index (same URL the Python worker used via argostranslate settings).
const PACKAGE_INDEX_URL: &str =
	"https://raw.githubusercontent.com/argosopentech/argospm-index/main/index.json";
/// Argos CDN blocks default UAs (403); send an app UA like the Python worker did.
const USER_AGENT: &str = "Captr-Translation/1.0";

/// Root holding installed `<src>_<tgt>` package dirs.
pub fn packages_root() -> PathBuf {
	if let Some(dir) = std::env::var_os("CAPTR_ARGOS_PACKAGES") {
		return PathBuf::from(dir);
	}
	if cfg!(windows) {
		if let Some(appdata) = std::env::var_os("APPDATA") {
			return PathBuf::from(appdata)
				.join("com.captr.desktop")
				.join("argos")
				.join("packages");
		}
	}
	let base = std::env::var_os("HOME")
		.map(PathBuf::from)
		.unwrap_or_else(std::env::temp_dir);
	base.join(".local/share/com.captr.desktop/argos/packages")
}

/// Extracted package dir for one pair: `<root>/<src>_<tgt>`.
pub fn package_dir(source: &str, target: &str) -> PathBuf {
	packages_root().join(format!("{source}_{target}"))
}

/// A pair counts as installed when its SentencePiece model is present (the file
/// ct2rs loads alongside `model/`); metadata.json is preferred for the codes list.
fn is_installed(dir: &std::path::Path) -> bool {
	dir.join("sentencepiece.model").is_file()
}

/// Scan installed packages. Codes come from `metadata.json` (`from_code`/`to_code`),
/// falling back to splitting the `<src>_<tgt>` dir name.
pub fn installed_packages() -> Vec<InstalledPackage> {
	let root = packages_root();
	let Ok(entries) = std::fs::read_dir(&root) else {
		return Vec::new();
	};
	let mut packages = Vec::new();
	for entry in entries.flatten() {
		let dir = entry.path();
		if !dir.is_dir() || !is_installed(&dir) {
			continue;
		}
		let codes = read_metadata_codes(&dir).or_else(|| {
			dir.file_name()
				.and_then(|n| n.to_str())
				.and_then(|n| n.split_once('_'))
				.map(|(s, t)| (s.to_owned(), t.to_owned()))
		});
		if let Some((source_language, target_language)) = codes {
			packages.push(InstalledPackage {
				source_language,
				target_language,
			});
		}
	}
	packages.sort_by(|a, b| {
		(a.source_language.as_str(), a.target_language.as_str())
			.cmp(&(b.source_language.as_str(), b.target_language.as_str()))
	});
	packages
}

fn read_metadata_codes(dir: &std::path::Path) -> Option<(String, String)> {
	let text = std::fs::read_to_string(dir.join("metadata.json")).ok()?;
	let value: serde_json::Value = serde_json::from_str(&text).ok()?;
	Some((
		value.get("from_code")?.as_str()?.to_owned(),
		value.get("to_code")?.as_str()?.to_owned(),
	))
}

fn percent(downloaded: u64, total: Option<u64>) -> Option<u8> {
	total.filter(|t| *t > 0).map(|t| ((downloaded.min(t) * 100) / t) as u8)
}

/// Download + install the Argos package for a pair (online, user-initiated),
/// reporting `index`/`downloading`/`extracting` stages via `on_progress`
/// (the command layer forwards these as Tauri events). Returns the Python
/// installer's old stdout line for UI compatibility.
pub fn install_with_progress(
	source: &str,
	target: &str,
	mut on_progress: impl FnMut(InstallProgress),
) -> Result<String, String> {
	let mut progress = |stage: &str, downloaded_bytes: u64, total_bytes: Option<u64>| {
		on_progress(InstallProgress {
			stage: stage.to_owned(),
			source_language: source.to_owned(),
			target_language: target.to_owned(),
			downloaded_bytes,
			total_bytes,
			percent: percent(downloaded_bytes, total_bytes),
		});
	};
	progress("index", 0, None);
	let root = packages_root();
	std::fs::create_dir_all(&root)
		.map_err(|e| format!("Could not create Argos packages dir {}: {e}", root.display()))?;

	let index: serde_json::Value = ureq::get(PACKAGE_INDEX_URL)
		.set("User-Agent", USER_AGENT)
		.timeout(std::time::Duration::from_secs(30))
		.call()
		.map_err(|e| format!("Could not fetch Argos package index: {e}"))?
		.into_json()
		.map_err(|e| format!("Could not parse Argos package index: {e}"))?;
	let package = index
		.as_array()
		.and_then(|items| {
			items.iter().find(|p| {
				p.get("from_code").and_then(|v| v.as_str()) == Some(source)
					&& p.get("to_code").and_then(|v| v.as_str()) == Some(target)
			})
		})
		.ok_or_else(|| {
			format!("No direct Argos package found for {source} -> {target}. Check available packages.")
		})?;
	let url = package
		.get("links")
		.and_then(|l| l.as_array())
		.and_then(|links| links.first())
		.and_then(|l| l.as_str())
		.ok_or_else(|| format!("Argos package for {source} -> {target} has no download link"))?
		.to_owned();

	let archive_path = root.join(format!(".{source}_{target}.argosmodel"));
	let response = ureq::get(&url)
		.set("User-Agent", USER_AGENT)
		.timeout(std::time::Duration::from_secs(600))
		.call()
		.map_err(|e| format!("Could not download Argos package: {e}"))?;
	let total_bytes = response
		.header("Content-Length")
		.and_then(|v| v.parse::<u64>().ok())
		.filter(|t| *t > 0);
	// Stream to disk (not a Vec) so the ~100 MB package reports progress
	// chunk by chunk. Emit on percent change, or every 1 MB when the
	// server sent no Content-Length (percent then stays null).
	let download = (|| -> Result<u64, String> {
		let mut reader = response.into_reader();
		let mut out = std::fs::File::create(&archive_path)
			.map_err(|e| format!("Could not save Argos package: {e}"))?;
		let (mut downloaded, mut last_sent, mut last_percent) = (0u64, 0u64, None);
		let mut buf = [0u8; 64 * 1024];
		progress("downloading", 0, total_bytes);
		loop {
			let n = reader
				.read(&mut buf)
				.map_err(|e| format!("Could not download Argos package: {e}"))?;
			if n == 0 {
				break;
			}
			out.write_all(&buf[..n])
				.map_err(|e| format!("Could not save Argos package: {e}"))?;
			downloaded += n as u64;
			let pct = percent(downloaded, total_bytes);
			if pct != last_percent || downloaded - last_sent >= 1024 * 1024 {
				progress("downloading", downloaded, total_bytes);
				last_sent = downloaded;
				last_percent = pct;
			}
		}
		Ok(downloaded)
	})();
	let downloaded = match download {
		Ok(d) => d,
		Err(e) => {
			let _ = std::fs::remove_file(&archive_path);
			return Err(e);
		}
	};
	progress("downloading", downloaded.max(total_bytes.unwrap_or(0)), total_bytes);
	progress("extracting", 0, None);

	let result = extract_archive(&archive_path, &root);
	let _ = std::fs::remove_file(&archive_path);
	result?;
	normalize_extracted(source, target)?;

	let dir = package_dir(source, target);
	if !is_installed(&dir) {
		return Err(format!(
			"Downloaded Argos package for {source} -> {target} is missing sentencepiece.model"
		));
	}
	Ok(format!("Installed {source} -> {target}"))
}

/// Normalize the extracted top-level dir to `<src>_<tgt>`: old packages zip as
/// `en_fr/...`, newer ones as `translate-en_fr-1_9/...`. Finds the dir whose
/// metadata matches the pair and renames it (replacing any previous install).
fn normalize_extracted(source: &str, target: &str) -> Result<(), String> {
	let root = packages_root();
	let canonical = package_dir(source, target);
	if is_installed(&canonical) {
		return Ok(());
	}
	let want = format!("{source}_{target}");
	let entries = std::fs::read_dir(&root)
		.map_err(|e| format!("Could not list Argos packages dir {}: {e}", root.display()))?;
	for entry in entries.flatten() {
		let dir = entry.path();
		if !dir.is_dir() || !is_installed(&dir) {
			continue;
		}
		let matches = read_metadata_codes(&dir)
			.map(|(s, t)| s == source && t == target)
			.unwrap_or_else(|| {
				dir.file_name()
					.and_then(|n| n.to_str())
					.is_some_and(|n| n.contains(&want))
			});
		if matches {
			let _ = std::fs::remove_dir_all(&canonical);
			std::fs::rename(&dir, &canonical).map_err(|e| {
				format!("Could not move extracted Argos package into place: {e}")
			})?;
			return Ok(());
		}
	}
	Ok(())
}

/// Unzip an `.argosmodel` into `root` (entries are `<pair>/...`), replacing
/// entries in place. Entry paths are traversal-checked.
#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn percent_clamps_and_handles_unknown_total() {
		assert_eq!(percent(0, Some(200)), Some(0));
		assert_eq!(percent(50, Some(200)), Some(25));
		assert_eq!(percent(999, Some(200)), Some(100));
		assert_eq!(percent(50, None), None);
		assert_eq!(percent(50, Some(0)), None);
	}

	/// Network test: downloads a real Argos pair into a temp packages root.
	/// Run with: cargo test -- --ignored install_downloads_real_package
	#[test]
	#[ignore = "needs network; writes to a temp dir"]
	fn install_downloads_real_package() {
		let root = std::env::temp_dir().join("captr-test-argos-packages");
		let _ = std::fs::remove_dir_all(&root);
		std::env::set_var("CAPTR_ARGOS_PACKAGES", &root);

		let line = install_with_progress("en", "fr", |_| {}).expect("install en->fr");
		assert_eq!(line, "Installed en -> fr");
		assert!(package_dir("en", "fr").join("model/model.bin").is_file());
		assert!(package_dir("en", "fr").join("sentencepiece.model").is_file());

		let installed = installed_packages();
		assert!(
			installed
				.iter()
				.any(|p| p.source_language == "en" && p.target_language == "fr"),
			"installed list missing en->fr"
		);
		let _ = std::fs::remove_dir_all(&root);
	}
}

fn extract_archive(archive_path: &std::path::Path, root: &std::path::Path) -> Result<(), String> {
	let file = std::fs::File::open(archive_path)
		.map_err(|e| format!("Could not open Argos package: {e}"))?;
	let mut archive = zip::ZipArchive::new(file)
		.map_err(|e| format!("Could not read Argos package: {e}"))?;
	for i in 0..archive.len() {
		let mut entry = archive
			.by_index(i)
			.map_err(|e| format!("Could not read Argos package entry: {e}"))?;
		let Some(rel) = entry.enclosed_name() else {
			continue;
		};
		let out_path = root.join(&rel);
		if entry.is_dir() {
			std::fs::create_dir_all(&out_path)
				.map_err(|e| format!("Could not create {}: {e}", out_path.display()))?;
		} else {
			if let Some(parent) = out_path.parent() {
				std::fs::create_dir_all(parent)
					.map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
			}
			let mut out = std::fs::File::create(&out_path)
				.map_err(|e| format!("Could not write {}: {e}", out_path.display()))?;
			io::copy(&mut entry, &mut out)
				.map_err(|e| format!("Could not extract {}: {e}", out_path.display()))?;
		}
	}
	Ok(())
}
