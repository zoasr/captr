use base64::{engine::general_purpose::STANDARD as BASE64, Engine as Base64Engine};
use image::ImageFormat;
use ppocr_rs::{ModelHub, ModelPaths, OcrLite, OcrOptions, PpOcrVersion};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rect {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    action: String,
    #[serde(default)]
    image_base64: String,
    #[serde(default)]
    rect: Option<Rect>,
    #[serde(default = "default_language")]
    source_language: String,
}

fn default_language() -> String {
    "en".to_owned()
}

// ponytail: one engine at a time; changing script drops the old ONNX sessions
// instead of accumulating engines like the Python worker's global cache did.
struct EngineState {
    root: PathBuf,
    cjk: ModelPaths,
    current: Option<&'static str>,
    engine: Option<OcrLite>,
}

impl EngineState {
    fn new() -> Result<Self, String> {
        let root = model_root()?;
        let hub = ModelHub::new(root.clone());
        let cjk = hub.ensure(PpOcrVersion::V6Small).map_err(|e| e.to_string())?;
        Ok(Self {
            root,
            cjk,
            current: None,
            engine: None,
        })
    }

    fn engine_for(&mut self, key: &'static str) -> Result<&mut OcrLite, String> {
        if self.current != Some(key) {
            let engine = self.build_engine(key)?;
            self.engine = Some(engine);
            self.current = Some(key);
        }
        self.engine
            .as_mut()
            .ok_or_else(|| "OCR model is not loaded".to_owned())
    }

    fn build_engine(&self, key: &'static str) -> Result<OcrLite, String> {
        let (recognition, dictionary) = if key == "v6" {
            (self.cjk.rec_onnx.clone(), self.cjk.dict_txt.clone())
        } else {
            ensure_script_model(&self.root, key)?
        };
        let mut engine = OcrLite::new();
        engine
            .init_models_no_angle(
                path_str(&self.cjk.det_onnx)?,
                path_str(&recognition)?,
                path_str(&dictionary)?,
                thread_count(),
            )
            .map_err(|e| e.to_string())?;
        Ok(engine)
    }

    fn handle(&mut self, request: Request) -> Result<Value, String> {
        if request.action == "warm" {
            self.engine_for(model_key(&request.source_language))?;
            return Ok(json!({ "ok": true }));
        }
        if request.action != "ocr" {
            return Err(format!("Unknown OCR action: {}", request.action));
        }
        recognize(&request, self.engine_for(model_key(&request.source_language))?)
    }
}

fn model_key(language: &str) -> &'static str {
    match language {
        "ar" => "arabic",
        "ru" => "cyrillic",
        "hi" => "devanagari",
        "ko" => "korean",
        _ => "v6",
    }
}

fn model_root() -> Result<PathBuf, String> {
    if let Some(directory) = env::var_os("SCREEN_TRANSLATOR_MODEL_DIR") {
        return Ok(PathBuf::from(directory));
    }
    let base = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(env::temp_dir);
    Ok(base.join("screen-translator").join("ocr-models"))
}

fn thread_count() -> usize {
    // ponytail: capped at 8 to avoid oversized ONNX pools on high-core boxes; raise if profiling warrants it.
    std::thread::available_parallelism()
        .map(|count| count.get().min(8))
        .unwrap_or(4)
}

fn path_str(path: &Path) -> Result<&str, String> {
    path.to_str()
        .ok_or_else(|| format!("Model path is not UTF-8: {}", path.display()))
}

fn download_if_missing(url: &str, path: &Path) -> Result<(), String> {
    if fs::metadata(path).map(|meta| meta.len() > 0).unwrap_or(false) {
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

fn dictionary_from_yml(yaml: &str) -> Vec<String> {
    let mut in_dictionary = false;
    let mut characters = Vec::new();
    for line in yaml.lines() {
        // ponytail: trim ASCII only — U+3000 is a real dictionary character.
        let trimmed = line.trim_start().trim_end_matches([' ', '\t', '\r']);
        if !in_dictionary {
            in_dictionary = trimmed.starts_with("character_dict:");
            continue;
        }
        if let Some(raw) = trimmed.strip_prefix("- ") {
            let character = raw
                .strip_prefix('\'')
                .and_then(|value| value.strip_suffix('\''))
                .map(|value| value.replace("''", "'"))
                .unwrap_or_else(|| raw.to_owned());
            characters.push(character);
        } else if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        } else {
            break;
        }
    }
    characters
}

fn ensure_dictionary(yaml_path: &Path, dictionary_path: &Path) -> Result<(), String> {
    if fs::metadata(dictionary_path)
        .map(|meta| meta.len() > 0)
        .unwrap_or(false)
    {
        return Ok(());
    }
    let yaml = fs::read_to_string(yaml_path).map_err(|e| e.to_string())?;
    let characters = dictionary_from_yml(&yaml);
    if characters.is_empty() {
        return Err(format!(
            "No character dictionary found in {}",
            yaml_path.display()
        ));
    }
    fs::write(dictionary_path, characters.join("\n")).map_err(|e| e.to_string())
}

fn ensure_script_model(root: &Path, key: &str) -> Result<(PathBuf, PathBuf), String> {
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

fn recognize(request: &Request, engine: &mut OcrLite) -> Result<Value, String> {
    let bytes = BASE64.decode(&request.image_base64).map_err(|e| e.to_string())?;
    let image =
        image::load_from_memory_with_format(&bytes, ImageFormat::Png).map_err(|e| e.to_string())?;
    let rect = request.rect.as_ref().ok_or("OCR request is missing rect")?;
    let x = rect.x.min(image.width());
    let y = rect.y.min(image.height());
    let width = rect.width.min(image.width() - x);
    let height = rect.height.min(image.height() - y);
    if width == 0 || height == 0 {
        return Err("Selected rectangle is outside the captured image.".to_owned());
    }
    let crop = image.crop_imm(x, y, width, height).to_rgb8();
    let result = engine
        .detect_with_options(
            &crop,
            // 50px padding keeps glyphs near the selection edge intact; 960 matches
            // PaddleOCR's det limit and cuts inference cost on full-screen crops.
            50,
            960,
            0.6,
            0.3,
            1.6,
            false,
            false,
            OcrOptions {
                use_doc_orientation: false,
                ..OcrOptions::default()
            },
        )
        .map_err(|e| e.to_string())?;
    let blocks = result
        .text_blocks
        .into_iter()
        .map(|block| {
            json!({
                "id": uuid::Uuid::new_v4().to_string(),
                "text": block.text,
                "confidence": block.text_score,
                "polygon": block.box_points.into_iter()
                    .map(|point| [point.x as f32, point.y as f32])
                    .collect::<Vec<_>>(),
            })
        })
        .collect::<Vec<_>>();
    Ok(json!({
        "imageWidth": width,
        "imageHeight": height,
        "blocks": blocks,
    }))
}

pub fn run_worker() {
    let mut state = match EngineState::new() {
        Ok(state) => state,
        Err(error) => {
            eprintln!("[ocr] model initialization failed: {error}");
            return;
        }
    };
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut output = stdout.lock();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(line) => line,
            Err(error) => {
                eprintln!("[ocr] stdin error: {error}");
                break;
            }
        };
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Request>(&line) {
            Ok(request) => state
                .handle(request)
                .unwrap_or_else(|error| json!({ "error": error })),
            Err(error) => json!({ "error": format!("Invalid request: {error}") }),
        };
        if writeln!(output, "{response}").is_err() || output.flush().is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictionary_parser_unwraps_quoted_yaml_values() {
        let yaml =
            "PostProcess:\n  character_dict:\n  - '!' \n  - ''''\n  - ا\n  - \u{3000}\n  name: done\n";
        assert_eq!(dictionary_from_yml(yaml), vec!["!", "'", "ا", "\u{3000}"]);
    }

    #[test]
    fn script_models_cover_every_non_latin_language() {
        for language in ["ar", "ru", "hi", "ko"] {
            assert_ne!(model_key(language), "v6");
        }
    }
}
