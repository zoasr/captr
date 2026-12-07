//! OCR model root + `ppocrv5` script model provisioning.
//!
//! Default root is `%LOCALAPPDATA%\com.captr.desktop\ocr-models` (Tauri
//! identifier dir, matching `app_local_data_dir`) — deliberately NOT
//! `%LOCALAPPDATA%\captr\...`: on Windows' case-insensitive filesystem that
//! collides with the NSIS per-user install dir `%LOCALAPPDATA%\Captr\`.

use super::dictionary::ensure_dictionary;
use super::download::download_if_missing;
use std::path::{Path, PathBuf};

/// Model root. `CAPTR_MODEL_DIR`, else `LOCALAPPDATA`/`HOME`/temp + `com.captr.desktop/ocr-models`.
pub fn model_root() -> Result<PathBuf, String> {
    if let Some(directory) = std::env::var_os("CAPTR_MODEL_DIR") {
        let path = PathBuf::from(directory);
        // A relative override would be resolved against the dev command's CWD
        // (`src-tauri`), yielding paths like `src-tauri/…/det.onnx`. Anchor it
        // once here so downloads and ONNX sessions use the same absolute path.
        return Ok(if path.is_absolute() {
            path
        } else {
            std::env::current_dir()
                .map_err(|e| format!("Could not resolve current directory: {e}"))?
                .join(path)
        });
    }
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    Ok(base.join("com.captr.desktop").join("ocr-models"))
}

/// Files shipped in the bundle (packaging Phase 3), relative to a models root.
/// Keep in sync with `scripts/fetch_ocr_models.py` FILES/DICTS.
const BUNDLED_FILES: &[&str] = &[
	"pp_ocrv6_small/det.onnx",
	"pp_ocrv6_small/rec.onnx",
	"pp_ocrv6_small/rec_inference.yml",
	"pp_ocrv6_small/dict.txt",
	"ppocrv5_arabic/rec.onnx",
	"ppocrv5_arabic/inference.yml",
	"ppocrv5_arabic/dict.txt",
	"ppocrv5_cyrillic/rec.onnx",
	"ppocrv5_cyrillic/inference.yml",
	"ppocrv5_cyrillic/dict.txt",
	"ppocrv5_devanagari/rec.onnx",
	"ppocrv5_devanagari/inference.yml",
	"ppocrv5_devanagari/dict.txt",
	"ppocrv5_korean/rec.onnx",
	"ppocrv5_korean/inference.yml",
	"ppocrv5_korean/dict.txt",
];

/// Locate bundled OCR models (packaging Phase 3): the dir containing
/// `pp_ocrv6_small/`. Candidates, first hit wins: `$CAPTR_BUNDLED_MODELS`,
/// Tauri `resource_dir()/models/ocr` (installer layout; bundle map
/// `resources/models/` -> `models/`), `<exe_dir>/models/ocr` (portable-zip
/// layout, same tree), `<exe_dir>/resources/models/ocr` (dev source layout).
pub fn find_bundled_models(resource_models: Option<PathBuf>) -> Option<PathBuf> {
	let mut candidates: Vec<PathBuf> = Vec::new();
	if let Some(dir) = std::env::var_os("CAPTR_BUNDLED_MODELS") {
		candidates.push(PathBuf::from(dir));
	}
	if let Some(dir) = resource_models {
		candidates.push(dir);
	}
	if let Ok(exe) = std::env::current_exe() {
		if let Some(dir) = exe.parent() {
			candidates.push(dir.join("models/ocr"));
			candidates.push(dir.join("resources/models/ocr"));
		}
	}
	candidates
		.into_iter()
		.find(|dir| dir.join("pp_ocrv6_small/det.onnx").is_file())
}

/// Copy any missing bundled model files into `model_root()` (first run of a
/// packaged build). Best-effort: failures log to stderr and leave the existing
/// download-on-missing fallback to cover them. Returns files copied.
pub fn seed_bundled_models(source_root: &Path) -> usize {
	let Ok(root) = model_root() else { return 0 };
	let mut copied = 0;
	for rel in BUNDLED_FILES {
		let src = source_root.join(rel);
		if !src.is_file() {
			continue;
		}
		let dst = root.join(rel);
		if std::fs::metadata(&dst).map(|m| m.len() > 0).unwrap_or(false) {
			continue;
		}
		if let Some(parent) = dst.parent() {
			if let Err(e) = std::fs::create_dir_all(parent) {
				eprintln!("[captr] could not create {}: {e}", parent.display());
				continue;
			}
		}
		match std::fs::copy(&src, &dst) {
			Ok(_) => copied += 1,
			Err(e) => eprintln!("[captr] could not seed OCR model {rel}: {e}"),
		}
	}
	copied
}

/// `ppocrv5_{key}`: `rec.onnx`, `inference.yml`, `dict.txt`. HF `PaddlePaddle/{key}_PP-OCRv5_mobile_rec_onnx`.
///
/// `download_if_missing inference.onnx→rec.onnx`, `inference.yml`, `ensure_dictionary`.
pub fn ensure_script_model(root: &Path, key: &str) -> Result<(PathBuf, PathBuf), String> {
    let directory = root.join(format!("ppocrv5_{key}"));
    let recognition = directory.join("rec.onnx");
    let yaml_path = directory.join("inference.yml");
    let dictionary_path = directory.join("dict.txt");
    let base =
        format!("https://huggingface.co/PaddlePaddle/{key}_PP-OCRv5_mobile_rec_onnx/resolve/main");
    download_if_missing(&format!("{base}/inference.onnx"), &recognition)?;
    download_if_missing(&format!("{base}/inference.yml"), &yaml_path)?;
    ensure_dictionary(&yaml_path, &dictionary_path)?;
    Ok((recognition, dictionary_path))
}
