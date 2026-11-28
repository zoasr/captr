//! OCR model root + `ppocrv5` script model provisioning.

use super::dictionary::ensure_dictionary;
use super::download::download_if_missing;
use std::path::{Path, PathBuf};

/// Model root. `SCREEN_TRANSLATOR_MODEL_DIR`, else `LOCALAPPDATA`/`HOME`/temp + `captr/ocr-models`.
pub fn model_root() -> Result<PathBuf, String> {
    if let Some(directory) = std::env::var_os("SCREEN_TRANSLATOR_MODEL_DIR") {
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
    Ok(base.join("captr").join("ocr-models"))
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
