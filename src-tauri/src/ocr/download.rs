//! Model download with atomic `.part` rename.

use std::{fs, io, path::Path};

/// Download `url` to `path` if missing/empty. Atomic-ish `.part` rename.
///
/// Skip if `fs::metadata.len>0`. `create_dir_all`. `eprintln!("[ocr] downloading …")`.
/// `ureq::get.call`, `into_reader`, `io::copy`, `File::create`, drop, `fs::rename`;
/// rename fallback removes dest then rename. `Model download failed`. `ponytail`.
pub fn download_if_missing(url: &str, path: &Path) -> Result<(), String> {
	if fs::metadata(path)
		.map(|meta| meta.len() > 0)
		.unwrap_or(false)
	{
		return Ok(());
	}
	fs::create_dir_all(path.parent().unwrap_or_else(|| Path::new(".")))
		.map_err(|e| e.to_string())?;
	eprintln!("[ocr] downloading {}", path.display());
	let response = ureq::get(url)
		.call()
		.map_err(|e| format!("Model download failed: {e}"))?;
	let partial = path.with_file_name(format!(
		"{}.part",
		path.file_name().unwrap_or_default().to_string_lossy()
	));
	let mut file = fs::File::create(&partial).map_err(|e| e.to_string())?;
	let mut reader = response.into_reader();
	io::copy(&mut reader, &mut file).map_err(|e| e.to_string())?;
	drop(file);
	if fs::rename(&partial, path).is_err() {
		let _ = fs::remove_file(path);
		fs::rename(&partial, path).map_err(|e| e.to_string())?;
	}
	Ok(())
}
