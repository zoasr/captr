//! ONNX Runtime shared-library discovery for `ort` (`load-dynamic`).
//!
//! `ort` looks for a bare `libonnxruntime.so` / `libonnxruntime.dylib` /
//! `onnxruntime.dll` and panics when it cannot load it. The `download-binaries`
//! feature puts the library in a hashed `ort.pyke.io/dfbin` cache directory at
//! build time, which is not on the loader's search path on Linux/macOS. Resolve
//! the library here and set `ORT_DYLIB_PATH` before any `ort` API is called so
//! the OCR worker can start without manual environment setup.
//!
//! Search order: `ORT_DYLIB_PATH` (explicit override, honored as-is) →
//! `SCREEN_TRANSLATOR_ORT_DLL` / `ORT_LIB_LOCATION` directories → next to the
//! executable (dev/production layout) → the `ort.pyke.io/dfbin` cache. A bare
//! name is left untouched so the system loader can still find it.

use std::path::{Path, PathBuf};

/// Library filename `ort` expects on this target.
fn library_name() -> &'static str {
	if cfg!(target_os = "windows") {
		"onnxruntime.dll"
	} else if cfg!(target_os = "macos") {
		"libonnxruntime.dylib"
	} else {
		"libonnxruntime.so"
	}
}

/// `ort.pyke.io` cache root used by `ort-sys` `download-binaries`.
fn cache_root() -> Option<PathBuf> {
	if cfg!(target_os = "windows") {
		return std::env::var_os("LOCALAPPDATA").map(|value| PathBuf::from(value).join("ort.pyke.io"));
	}
	if cfg!(target_os = "macos") {
		return std::env::var_os("HOME")
			.map(|value| PathBuf::from(value).join("Library").join("Caches").join("ort.pyke.io"));
	}
	let xdg = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from);
	if let Some(path) = xdg.filter(|path| path.is_absolute()) {
		return Some(path.join("ort.pyke.io"));
	}
	std::env::var_os("HOME").map(|value| PathBuf::from(value).join(".cache").join("ort.pyke.io"))
}

/// Walk the hashed `dfbin` cache dirs (bounded depth) looking for the library.
fn find_in_cache(name: &str) -> Option<PathBuf> {
	fn walk(directory: &Path, name: &str, depth: usize) -> Option<PathBuf> {
		if depth > 4 {
			return None;
		}
		let direct = directory.join("onnxruntime").join("lib").join(name);
		if direct.is_file() {
			return Some(direct);
		}
		let entries = std::fs::read_dir(directory).ok()?;
		for entry in entries.flatten() {
			if entry.path().is_dir() {
				if let Some(found) = walk(&entry.path(), name, depth + 1) {
					return Some(found);
				}
			}
		}
		None
	}
	walk(&cache_root()?.join("dfbin"), name, 0)
}

/// Resolve and publish `ORT_DYLIB_PATH` so `ort` can load its native library.
///
/// Returns the resolved path, or `Err` with an actionable message when no
/// library was found. Must be called before the first `ort` API use; `ort`
/// reads the variable lazily via a `OnceLock`.
pub fn configure() -> Result<PathBuf, String> {
	if let Ok(path) = std::env::var("ORT_DYLIB_PATH") {
		if !path.trim().is_empty() {
			return Ok(PathBuf::from(path));
		}
	}
	let name = library_name();
	let mut directories = Vec::new();
	for variable in ["SCREEN_TRANSLATOR_ORT_DLL", "ORT_LIB_LOCATION"] {
		if let Some(path) = std::env::var_os(variable).map(PathBuf::from) {
			directories.push(path);
		}
	}
	if let Some(exe) = std::env::current_exe().ok() {
		if let Some(parent) = exe.parent() {
			directories.push(parent.to_path_buf());
		}
	}
	for directory in directories {
		let candidate = directory.join(name);
		if candidate.is_file() {
			let resolved = std::fs::canonicalize(&candidate).unwrap_or(candidate);
			std::env::set_var("ORT_DYLIB_PATH", &resolved);
			return Ok(resolved);
		}
	}
	if let Some(candidate) = find_in_cache(name) {
		let resolved = std::fs::canonicalize(&candidate).unwrap_or(candidate);
		std::env::set_var("ORT_DYLIB_PATH", &resolved);
		return Ok(resolved);
	}
	Err(format!(
		"ONNX Runtime library `{name}` was not found. Set ORT_DYLIB_PATH to the library file, or ship it next to the app executable."
	))
}
