mod ocr;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use image::{DynamicImage, ImageFormat};
use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    io::{BufRead, BufReader, Cursor, Write},
    process::{Child, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};
use xcap::{Monitor, Window};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureResult {
    image_base64: String,
    width: u32,
    height: u32,
    monitor_x: i32,
    monitor_y: i32,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct TranslationConfig {
    provider: String,
    endpoint: String,
    api_key: String,
    model: String,
}

impl Default for TranslationConfig {
    fn default() -> Self {
        Self {
            provider: "local".to_owned(),
            endpoint: "https://api.openai.com/v1".to_owned(),
            api_key: String::new(),
            model: "gpt-4o-mini".to_owned(),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppSettings {
    source_language: String,
    target_language: String,
    live_mode: bool,
    translation_config: TranslationConfig,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            source_language: "en".to_owned(),
            target_language: String::new(),
            live_mode: true,
            translation_config: TranslationConfig::default(),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredTranslationConfig {
    provider: String,
    endpoint: String,
    model: String,
}

impl Default for StoredTranslationConfig {
    fn default() -> Self {
        let defaults = TranslationConfig::default();
        Self {
            provider: defaults.provider,
            endpoint: defaults.endpoint,
            model: defaults.model,
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredSettings {
    source_language: String,
    target_language: String,
    live_mode: bool,
    translation_config: Option<StoredTranslationConfig>,
}

impl Default for StoredSettings {
    fn default() -> Self {
        let defaults = TranslationConfig::default();
        Self {
            source_language: "en".to_owned(),
            target_language: String::new(),
            live_mode: true,
            translation_config: Some(StoredTranslationConfig {
                provider: defaults.provider,
                endpoint: defaults.endpoint,
                model: defaults.model,
            }),
        }
    }
}

impl From<&AppSettings> for StoredSettings {
    fn from(settings: &AppSettings) -> Self {
        Self {
            source_language: settings.source_language.clone(),
            target_language: settings.target_language.clone(),
            live_mode: settings.live_mode,
            translation_config: Some(StoredTranslationConfig {
                provider: settings.translation_config.provider.clone(),
                endpoint: settings.translation_config.endpoint.clone(),
                model: settings.translation_config.model.clone(),
            }),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstalledPackage {
    source_language: String,
    target_language: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OverlaySession {
    capture: CaptureResult,
    source_language: String,
    target_language: String,
    translation_config: TranslationConfig,
    rect: Option<Rect>,
    live: bool,
}

#[derive(Default)]
struct SessionState(Mutex<Option<OverlaySession>>);

#[derive(Default)]
struct ImageState(Mutex<Option<DynamicImage>>);

#[derive(Clone, Default)]
struct LiveState(Arc<AtomicU64>);

const LIVE_INTERVAL_MS: u64 = 350;

impl LiveState {
    fn begin(&self) -> u64 {
        self.0.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn is_current(&self, generation: u64) -> bool {
        self.0.load(Ordering::SeqCst) == generation
    }
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct WorkerState {
    status: String,
    detail: String,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct WorkerStatus {
    ocr: WorkerState,
    translation: WorkerState,
}

#[derive(Clone, Default)]
struct StatusState(Arc<Mutex<WorkerStatus>>);

fn set_status(
    app: &AppHandle,
    state: &StatusState,
    ocr: bool,
    status: &str,
    detail: &str,
) {
    let mut guard = state.0.lock().unwrap_or_else(|error| error.into_inner());
    let target = if ocr { &mut guard.ocr } else { &mut guard.translation };
    *target = WorkerState {
        status: status.to_owned(),
        detail: detail.to_owned(),
    };
    let snapshot = guard.clone();
    drop(guard);
    let _ = app.emit("worker-status", snapshot);
}

#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct Rect {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OcrBlock {
    id: String,
    text: String,
    confidence: f32,
    polygon: Vec<[f32; 2]>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OcrResult {
    image_width: u32,
    image_height: u32,
    blocks: Vec<OcrBlock>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TranslationResult {
    translations: Vec<Translation>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LiveUpdate {
    recognized: OcrResult,
    translated: TranslationResult,
    latency_ms: u128,
    image_base64: String,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Translation {
    block_id: String,
    original: String,
    translated: String,
    source_language: String,
    target_language: String,
}

fn python_executable() -> String {
    if let Ok(python) = std::env::var("SCREEN_TRANSLATOR_PYTHON") {
        return python;
    }
    let venv_python = if cfg!(windows) {
        ".venv/Scripts/python.exe"
    } else {
        ".venv/bin/python"
    };
    let candidate = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(venv_python);
    if candidate.is_file() {
        return candidate.to_string_lossy().into_owned();
    }
    "python".to_string()
}

const KEYRING_SERVICE: &str = "com.screentranslator.desktop";

fn settings_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("settings.json"))
        .map_err(|e| format!("Could not resolve settings path: {e}"))
}

fn api_key_entry(provider: &str) -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, &format!("translation-api-key:{provider}"))
        .map_err(|e| format!("Could not open system keychain: {e}"))
}

fn load_api_key(provider: &str) -> String {
    api_key_entry(provider)
        .and_then(|entry| entry.get_password().map_err(|e| e.to_string()))
        .unwrap_or_default()
}

fn save_api_key(provider: &str, key: &str) -> Result<(), String> {
    let entry = api_key_entry(provider)?;
    if key.is_empty() {
        let _ = entry.delete_credential();
        Ok(())
    } else {
        entry
            .set_password(key)
            .map_err(|e| format!("Could not save API key to system keychain: {e}"))
    }
}

struct ChildProcess {
    child: Child,
    stdout: BufReader<ChildStdout>,
}

#[derive(Clone)]
struct Worker {
    process: Arc<Mutex<ChildProcess>>,
    script: String,
    app: AppHandle,
    status: StatusState,
    is_ocr: bool,
}

#[derive(Clone)]
struct Workers {
    ocr: Worker,
    translation: Worker,
}

impl Worker {
    fn shutdown(&self) {
        let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
        let _ = process.child.kill();
        let _ = process.child.wait();
    }

    fn is_dead(&self) -> bool {
        let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
        process.child.try_wait().map_or(true, |status| status.is_some())
    }

    fn restart(&self) -> Result<(), String> {
        set_status(
            &self.app,
            &self.status,
            self.is_ocr,
            "cold",
            "Worker exited — restarting and reloading models",
        );
        let mut process = self.process.lock().unwrap_or_else(|e| e.into_inner());
        *process = spawn_child_process(&self.script)?;
        Ok(())
    }
}

impl Workers {
    fn shutdown(&self) {
        self.ocr.shutdown();
        self.translation.shutdown();
    }
}

fn spawn_child_process(script: &str) -> Result<ChildProcess, String> {
    let script_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("workers")
        .join(script);
    let mut command = if script == "ocr_worker.rs" {
        let executable = std::env::current_exe()
            .map_err(|e| format!("Could not resolve app executable: {e}"))?;
        let mut command = Command::new(executable);
        command.arg("--ocr-worker");
        command
    } else {
        let mut command = Command::new(python_executable());
        command.arg(script_path);
        command
    };
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start worker: {e}. Check SCREEN_TRANSLATOR_PYTHON for Python workers."))?;
    let stdout = BufReader::new(
        child.stdout.take().ok_or("Worker stdout is unavailable")?,
    );
    if let Some(stderr) = child.stderr.take() {
        let name = script.to_owned();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                eprintln!("[{name}] {line}");
            }
        });
    }
    Ok(ChildProcess { child, stdout })
}

fn spawn_worker(
    script: &str,
    app: &AppHandle,
    status: &StatusState,
    is_ocr: bool,
) -> Result<Worker, String> {
    Ok(Worker {
        process: Arc::new(Mutex::new(spawn_child_process(script)?)),
        script: script.to_owned(),
        app: app.clone(),
        status: status.clone(),
        is_ocr,
    })
}

fn call_worker_once(worker: &Worker, payload: &serde_json::Value) -> Result<serde_json::Value, String> {
    let mut process = worker.process.lock().unwrap_or_else(|e| e.into_inner());
    let stdin = process.child.stdin.as_mut().ok_or("Worker stdin is unavailable")?;
    let mut request = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    request.push(b'\n');
    stdin.write_all(&request).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())?;

    let mut line = String::new();
    if process.stdout.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
        return Err("Worker exited unexpectedly".to_owned());
    }
    let response: serde_json::Value =
        serde_json::from_str(line.trim()).map_err(|e| format!("Invalid worker response: {e}"))?;
    if let Some(error) = response.get("error").and_then(|value| value.as_str()) {
        return Err(error.to_owned());
    }
    Ok(response)
}

fn call_worker(worker: &Worker, payload: serde_json::Value) -> Result<serde_json::Value, String> {
    match call_worker_once(worker, &payload) {
        Ok(response) => Ok(response),
        Err(error) => {
            // The translation worker exits on a language-pair switch so the OS
            // reclaims the previous model's memory; retry in a fresh process
            // even if try_wait has not reaped it yet.
            if worker.is_dead() || error == "Worker exited unexpectedly" {
                worker.restart()?;
                call_worker_once(worker, &payload)
            } else {
                Err(error)
            }
        }
    }
}

fn warm_workers(
    app: &AppHandle,
    status: &StatusState,
    workers: &Workers,
    source: &str,
    target: &str,
    config: &TranslationConfig,
) -> Result<(), String> {
    let ocr = workers.ocr.clone();
    let translation = workers.translation.clone();
    let ocr_app = app.clone();
    let translation_app = app.clone();
    let ocr_status = status.clone();
    let translation_status = status.clone();
    let ocr_source = source.to_owned();
    let translation_source = source.to_owned();
    let translation_target = target.to_owned();
    let translation_config = config.clone();
    let ocr_detail = format!("Loading {source} OCR models");
    let translation_detail = format!("Loading {source} → {target} translation model");
    let translation_ready_detail = format!("{source} → {target} loaded");
    let ocr_job = std::thread::spawn(move || {
        set_status(
            &ocr_app,
            &ocr_status,
            true,
            "warming",
            &ocr_detail,
        );
        let result = call_worker(
            &ocr,
            serde_json::json!({ "action": "warm", "sourceLanguage": ocr_source }),
        );
        match &result {
            Ok(_) => set_status(
                &ocr_app,
                &ocr_status,
                true,
                "ready",
                "OCR models loaded",
            ),
            Err(error) => set_status(&ocr_app, &ocr_status, true, "error", error),
        }
        result
    });
    let translation_job = std::thread::spawn(move || {
        set_status(
            &translation_app,
            &translation_status,
            false,
            "warming",
            &translation_detail,
        );
        let result = call_worker(
            &translation,
            serde_json::json!({
                "action": "warm",
                "sourceLanguage": translation_source,
                "targetLanguage": translation_target,
                "translationConfig": translation_config
            }),
        );
        match &result {
            Ok(_) => set_status(
                &translation_app,
                &translation_status,
                false,
                "ready",
                &translation_ready_detail,
            ),
            Err(error) => set_status(&translation_app, &translation_status, false, "error", error),
        }
        result
    });
    ocr_job
        .join()
        .map_err(|_| "OCR warm-up panicked".to_owned())??;
    translation_job
        .join()
        .map_err(|_| "Translation warm-up panicked".to_owned())??;
    Ok(())
}

fn capture_screen() -> Result<(DynamicImage, i32, i32), String> {
    let monitors = Monitor::all().map_err(|e| format!("Could not enumerate displays: {e}"))?;
    let monitor = monitors.into_iter()
        .find(|m| m.is_primary().unwrap_or(false))
        .ok_or("No primary monitor found")?;
    let x = monitor.x().map_err(|e| e.to_string())?;
    let y = monitor.y().map_err(|e| e.to_string())?;
    let image = monitor.capture_image().map_err(|e| format!("Screen capture failed: {e}"))?;
    Ok((DynamicImage::ImageRgba8(image), x, y))
}

// ponytail: capture the app window under the selection. XCap excludes our own process's
// windows, so overlay chips and toolbar can never leak into a live frame.
fn capture_window_region(rect: Rect) -> Result<(DynamicImage, Rect), String> {
    // The selection rect is in primary-monitor pixels; window bounds are screen pixels.
    let monitor = Monitor::all()
        .map_err(|e| format!("Could not enumerate displays: {e}"))?
        .into_iter()
        .find(|monitor| monitor.is_primary().unwrap_or(false))
        .ok_or("No primary monitor found")?;
    let monitor_x = monitor.x().map_err(|e| e.to_string())?;
    let monitor_y = monitor.y().map_err(|e| e.to_string())?;
    let center_x = monitor_x + (rect.x + rect.width / 2) as i32;
    let center_y = monitor_y + (rect.y + rect.height / 2) as i32;
    let mut target: Option<Window> = None;
    for window in Window::all().map_err(|e| format!("Could not enumerate windows: {e}"))? {
        if window.is_minimized().unwrap_or(true) {
            continue;
        }
        let (x, y) = match (window.x(), window.y()) {
            (Ok(x), Ok(y)) => (x, y),
            _ => continue,
        };
        let width = window.width().unwrap_or(0) as i32;
        let height = window.height().unwrap_or(0) as i32;
        if center_x >= x && center_x < x + width && center_y >= y && center_y < y + height {
            target = Some(window);
            break;
        }
    }
    let window = target.ok_or("No application window under the selection")?;
    let window_x = window.x().map_err(|e| e.to_string())?;
    let window_y = window.y().map_err(|e| e.to_string())?;
    let window_width = window.width().map_err(|e| e.to_string())?.max(1) as f32;
    let window_height = window.height().map_err(|e| e.to_string())?.max(1) as f32;
    let image = DynamicImage::ImageRgba8(
        window.capture_image().map_err(|e| format!("Window capture failed: {e}"))?,
    );
    // XCap upscales DPI-unaware windows, so map screen pixels into capture pixels.
    let scale_x = image.width() as f32 / window_width;
    let scale_y = image.height() as f32 / window_height;
    let left = monitor_x + rect.x as i32 - window_x;
    let top = monitor_y + rect.y as i32 - window_y;
    if left < 0 || top < 0 {
        return Err("Selection extends outside the application window".to_owned());
    }
    let crop_rect = Rect {
        x: (left as f32 * scale_x).round() as u32,
        y: (top as f32 * scale_y).round() as u32,
        width: (rect.width as f32 * scale_x).round().max(1.0) as u32,
        height: (rect.height as f32 * scale_y).round().max(1.0) as u32,
    };
    let (crop, _) = crop_region(&image, crop_rect)?;
    let size = Rect { x: 0, y: 0, width: crop.width(), height: crop.height() };
    Ok((crop, size))
}

fn capture_primary_monitor() -> Result<(CaptureResult, DynamicImage), String> {
    let (full, x, y) = capture_screen()?;
    let width = full.width();
    let height = full.height();
    let mut bytes = Cursor::new(Vec::new());
    full.write_to(&mut bytes, ImageFormat::Png)
        .map_err(|e| format!("Could not encode screenshot: {e}"))?;
    Ok((
        CaptureResult {
            image_base64: BASE64.encode(bytes.into_inner()),
            width,
            height,
            monitor_x: x,
            monitor_y: y,
        },
        full,
    ))
}

fn crop_region(image: &DynamicImage, rect: Rect) -> Result<(DynamicImage, Rect), String> {
    let x = rect.x.min(image.width());
    let y = rect.y.min(image.height());
    let width = rect.width.min(image.width() - x);
    let height = rect.height.min(image.height() - y);
    if width == 0 || height == 0 {
        return Err("Selected rectangle is outside the captured image".to_owned());
    }
    Ok((
        image.crop_imm(x, y, width, height),
        Rect { x: 0, y: 0, width, height },
    ))
}

fn encode_image(image: &DynamicImage) -> Result<String, String> {
    let mut bytes = Cursor::new(Vec::new());
    image
        .write_to(&mut bytes, ImageFormat::Png)
        .map_err(|e| format!("Could not encode crop: {e}"))?;
    Ok(BASE64.encode(bytes.into_inner()))
}

fn encode_crop(image: &DynamicImage, rect: Rect) -> Result<(String, Rect), String> {
    let (crop, crop_rect) = crop_region(image, rect)?;
    Ok((encode_image(&crop)?, crop_rect))
}

// ponytail: 64x64 luminance sample; exact match skips OCR, no tolerance for real text changes.
fn frame_signature(image: &DynamicImage) -> Vec<u8> {
    const GRID: u32 = 64;
    let width = image.width();
    let height = image.height();
    let bytes = image.as_bytes();
    let mut signature = Vec::with_capacity((GRID * GRID) as usize);
    for gy in 0..GRID {
        let y = ((gy as f32 + 0.5) / GRID as f32 * height as f32) as u32;
        for gx in 0..GRID {
            let x = ((gx as f32 + 0.5) / GRID as f32 * width as f32) as u32;
            let index = (y * width + x) as usize * 4;
            let r = bytes[index] as u32;
            let g = bytes[index + 1] as u32;
            let b = bytes[index + 2] as u32;
            signature.push(((r * 299 + g * 587 + b * 114) / 1000) as u8);
        }
    }
    signature
}

fn is_blank_signature(signature: &[u8]) -> bool {
    signature.iter().all(|&value| value < 8)
}

#[derive(Clone, Copy)]
struct BoxBounds {
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
}

impl BoxBounds {
    fn of(block: &OcrBlock) -> Option<Self> {
        let (first, rest) = block.polygon.split_first()?;
        let mut bounds = Self {
            left: first[0],
            top: first[1],
            right: first[0],
            bottom: first[1],
        };
        for point in rest {
            bounds.left = bounds.left.min(point[0]);
            bounds.top = bounds.top.min(point[1]);
            bounds.right = bounds.right.max(point[0]);
            bounds.bottom = bounds.bottom.max(point[1]);
        }
        Some(bounds)
    }

    fn width(self) -> f32 {
        (self.right - self.left).max(1.0)
    }

    fn height(self) -> f32 {
        (self.bottom - self.top).max(1.0)
    }
}

fn normalize_ocr_text(text: &str) -> String {
    text.chars()
        .filter(|character| !character.is_control() && *character != '\u{200b}')
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn lines_follow(last: BoxBounds, next: BoxBounds) -> bool {
    let gap = next.top - last.bottom;
    let overlap = last.right.min(next.right) - last.left.max(next.left);
    let height = last.height().max(next.height());
    let ratio = next.height() / last.height();
    gap >= -height * 0.35
        && gap <= height * 0.8
        && overlap >= last.width().min(next.width()) * 0.4
        && (0.5..=2.0).contains(&ratio)
}

// ponytail: merge OCR lines that stack in one column so the translator sees sentences
// instead of fragments. Swap in a layout model if this ever misgroups columns.
fn group_ocr_blocks(result: OcrResult) -> OcrResult {
    let mut lines = result
        .blocks
        .into_iter()
        .filter_map(|mut block| {
            block.text = normalize_ocr_text(&block.text);
            if block.confidence < 0.3 || !block.text.chars().any(char::is_alphanumeric) {
                return None;
            }
            let bounds = BoxBounds::of(&block)?;
            Some((block, bounds))
        })
        .collect::<Vec<_>>();
    lines.sort_by(|a, b| a.1.top.total_cmp(&b.1.top).then(a.1.left.total_cmp(&b.1.left)));

    let mut groups: Vec<(OcrBlock, BoxBounds, BoxBounds)> = Vec::new();
    for (block, bounds) in lines {
        let target = groups
            .iter()
            .rposition(|(_, _, last)| lines_follow(*last, bounds));
        if let Some(index) = target {
            let (group, union, last) = &mut groups[index];
            group.text.push(' ');
            group.text.push_str(&block.text);
            group.confidence = group.confidence.min(block.confidence);
            union.left = union.left.min(bounds.left);
            union.top = union.top.min(bounds.top);
            union.right = union.right.max(bounds.right);
            union.bottom = union.bottom.max(bounds.bottom);
            *last = bounds;
        } else {
            groups.push((block, bounds, bounds));
        }
    }

    OcrResult {
        image_width: result.image_width,
        image_height: result.image_height,
        blocks: groups
            .into_iter()
            .map(|(mut block, union, _)| {
                block.polygon = vec![
                    [union.left, union.top],
                    [union.right, union.top],
                    [union.right, union.bottom],
                    [union.left, union.bottom],
                ];
                block
            })
            .collect(),
    }
}

fn recognize_encoded(
    image_base64: String,
    crop_rect: Rect,
    source_language: &str,
    workers: &Workers,
) -> Result<OcrResult, String> {
    let value = call_worker(&workers.ocr, serde_json::json!({
        "action": "ocr",
        "imageBase64": image_base64,
        "rect": crop_rect,
        "sourceLanguage": source_language
    }))?;
    let result: OcrResult =
        serde_json::from_value(value).map_err(|e| format!("Invalid OCR response: {e}"))?;
    Ok(group_ocr_blocks(result))
}

fn recognize(
    image: &DynamicImage,
    rect: Rect,
    source_language: &str,
    workers: &Workers,
) -> Result<OcrResult, String> {
    let (image_base64, crop_rect) = encode_crop(image, rect)?;
    recognize_encoded(image_base64, crop_rect, source_language, workers)
}

fn translate_blocks(
    blocks: Vec<OcrBlock>,
    source_language: &str,
    target_language: &str,
    config: &TranslationConfig,
    workers: &Workers,
) -> Result<TranslationResult, String> {
    let value = call_worker(&workers.translation, serde_json::json!({
        "action": "translate",
        "blocks": blocks,
        "sourceLanguage": source_language,
        "targetLanguage": target_language,
        "translationConfig": config
    }))?;
    serde_json::from_value(value).map_err(|e| format!("Invalid translation response: {e}"))
}

// ponytail: block ids are fresh UUIDs per OCR call, so compare content instead.
fn result_signature(update: &LiveUpdate) -> u64 {
    let mut hasher = DefaultHasher::new();
    update.recognized.blocks.len().hash(&mut hasher);
    update.translated.translations.len().hash(&mut hasher);
    for (block, translation) in update
        .recognized
        .blocks
        .iter()
        .zip(update.translated.translations.iter())
    {
        block.text.hash(&mut hasher);
        translation.translated.hash(&mut hasher);
        for point in &block.polygon {
            (point[0] as i32).hash(&mut hasher);
            (point[1] as i32).hash(&mut hasher);
        }
    }
    hasher.finish()
}

#[tauri::command]
fn start_selection(
    app: AppHandle,
    state: State<'_, SessionState>,
    image_state: State<'_, ImageState>,
    live_state: State<'_, LiveState>,
    source_language: String,
    target_language: String,
    translation_config: TranslationConfig,
    live: bool,
) -> Result<(), String> {
    let _ = live_state.begin();
    let _ = app.emit("live-stopped", ());
    // ponytail: one-shot hide at selection start, never per frame. Keeps old chips out of the new frame.
    let overlay = app
        .get_webview_window("overlay")
        .ok_or("Overlay window is missing")?;
    let _ = overlay.hide();
    if let Some(toolbar) = app.get_webview_window("main") {
        let _ = toolbar.hide();
    }
    let (capture, image) = capture_primary_monitor()?;
    *image_state.0.lock().map_err(|e| e.to_string())? = Some(image);
    let session = OverlaySession {
        capture: capture.clone(),
        source_language,
        target_language,
        translation_config,
        rect: None,
        live,
    };
    *state.0.lock().map_err(|e| e.to_string())? = Some(session.clone());
    overlay
        .set_position(PhysicalPosition {
            x: capture.monitor_x,
            y: capture.monitor_y,
        })
        .map_err(|e| e.to_string())?;
    overlay
        .set_size(PhysicalSize {
            width: capture.width,
            height: capture.height,
        })
        .map_err(|e| e.to_string())?;
    overlay
        .set_ignore_cursor_events(false)
        .map_err(|e| e.to_string())?;
    overlay.show().map_err(|e| e.to_string())?;
    overlay.set_focus().map_err(|e| e.to_string())?;
    app.emit_to("overlay", "overlay-start", session)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_session(state: State<'_, SessionState>) -> Option<OverlaySession> {
    state.0.lock().ok()?.clone()
}

#[tauri::command]
fn start_live(
    app: AppHandle,
    state: State<'_, SessionState>,
    live_state: State<'_, LiveState>,
    workers: State<'_, Workers>,
    status: State<'_, StatusState>,
    rect: Rect,
) -> Result<(), String> {
    let generation = live_state.begin();
    let session = {
        let mut guard = state.0.lock().map_err(|e| e.to_string())?;
        let current = guard.as_mut().ok_or("No overlay session is active")?;
        current.rect = Some(rect);
        current.live = true;
        current.clone()
    };
    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay
            .set_ignore_cursor_events(true)
            .map_err(|e| e.to_string())?;
    }
    if let Some(toolbar) = app.get_webview_window("main") {
        let _ = toolbar.show();
    }
    app.emit("live-started", session.clone())
        .map_err(|e| e.to_string())?;
    let status = StatusState::clone(&status);
    let workers = Workers::clone(&workers);
    let live_state = LiveState::clone(&live_state);
    std::thread::spawn(move || {
        run_live_loop(app, status, workers, live_state, generation, session);
    });
    Ok(())
}

fn report_live_error(app: &AppHandle, last_error: &mut Option<String>, error: String) {
    if last_error.as_deref() != Some(error.as_str()) {
        let _ = app.emit("live-error", error.clone());
        *last_error = Some(error);
    }
}

fn run_live_loop(
    app: AppHandle,
    status: StatusState,
    workers: Workers,
    live: LiveState,
    generation: u64,
    session: OverlaySession,
) {
    let rect = match session.rect {
        Some(rect) => rect,
        None => return,
    };
    let mut last_error: Option<String> = None;
    let mut last_frame: Option<Vec<u8>> = None;
    let mut last_result: Option<u64> = None;
    loop {
        if !live.is_current(generation) {
            break;
        }
        let (crop, crop_rect) = match capture_window_region(rect) {
            Ok(captured) => captured,
            Err(error) => {
                set_status(&app, &status, true, "error", &error);
                report_live_error(&app, &mut last_error, error);
                std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
                continue;
            }
        };
        let frame = frame_signature(&crop);
        if is_blank_signature(&frame) {
            let error = "Capture appears blank — retrying".to_owned();
            set_status(&app, &status, true, "error", &error);
            report_live_error(&app, &mut last_error, error);
            std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
            continue;
        }
        if last_frame.as_deref() == Some(frame.as_slice()) {
            std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
            continue;
        }

        let started = Instant::now();
        set_status(&app, &status, true, "busy", "Recognizing text");
        let image_base64 = match encode_image(&crop) {
            Ok(encoded) => encoded,
            Err(error) => {
                set_status(&app, &status, true, "error", &error);
                report_live_error(&app, &mut last_error, error);
                std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
                continue;
            }
        };
        let recognized = match recognize_encoded(
            image_base64.clone(),
            crop_rect,
            &session.source_language,
            &workers,
        ) {
            Ok(recognized) => recognized,
            Err(error) => {
                set_status(&app, &status, true, "error", &error);
                report_live_error(&app, &mut last_error, error);
                std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
                continue;
            }
        };
        set_status(&app, &status, true, "ready", "OCR models loaded");
        set_status(
            &app,
            &status,
            false,
            "busy",
            &format!("Translating {} block(s)", recognized.blocks.len()),
        );
        let translated = match translate_blocks(
            recognized.blocks.clone(),
            &session.source_language,
            &session.target_language,
            &session.translation_config,
            &workers,
        ) {
            Ok(translated) => translated,
            Err(error) => {
                set_status(&app, &status, false, "error", &error);
                report_live_error(&app, &mut last_error, error);
                std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
                continue;
            }
        };
        set_status(
            &app,
            &status,
            false,
            "ready",
            &format!("{} → {} loaded", session.source_language, session.target_language),
        );
        let update = LiveUpdate {
            recognized,
            translated,
            latency_ms: started.elapsed().as_millis(),
            image_base64,
        };
        let result = result_signature(&update);
        last_frame = Some(frame);
        let had_error = last_error.is_some();
        last_error = None;
        if last_result != Some(result) || had_error {
            last_result = Some(result);
            let _ = app.emit("live-update", update);
        }
        std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
    }
}

#[tauri::command]
fn end_overlay(
    app: AppHandle,
    state: State<'_, SessionState>,
    image_state: State<'_, ImageState>,
    live_state: State<'_, LiveState>,
    hide: bool,
) -> Result<(), String> {
    let _ = live_state.begin();
    let _ = app.emit("live-stopped", ());
    *state.0.lock().map_err(|e| e.to_string())? = None;
    *image_state.0.lock().map_err(|e| e.to_string())? = None;
    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay
            .set_ignore_cursor_events(true)
            .map_err(|e| e.to_string())?;
        if hide {
            overlay.hide().map_err(|e| e.to_string())?;
        }
    }
    if let Some(toolbar) = app.get_webview_window("main") {
        toolbar.show().map_err(|e| e.to_string())?;
        toolbar.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn prepare(
    app: AppHandle,
    source_language: String,
    target_language: String,
    translation_config: TranslationConfig,
    workers: State<'_, Workers>,
    status: State<'_, StatusState>,
) -> Result<(), String> {
    let workers = Workers::clone(&workers);
    let status = StatusState::clone(&status);
    tauri::async_runtime::spawn_blocking(move || {
        warm_workers(&app, &status, &workers, &source_language, &target_language, &translation_config)
    })
    .await
    .map_err(|e| format!("Warm-up task failed: {e}"))?
}

#[tauri::command]
async fn run_ocr(
    app: AppHandle,
    rect: Rect,
    source_language: String,
    workers: State<'_, Workers>,
    status: State<'_, StatusState>,
    image_state: State<'_, ImageState>,
) -> Result<OcrResult, String> {
    set_status(&app, &status, true, "busy", "Recognizing text");
    let image = image_state
        .0
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clone()
        .ok_or("No captured image is available")?;
    let workers = Workers::clone(&workers);
    let result = tauri::async_runtime::spawn_blocking(move || {
        recognize(&image, rect, &source_language, &workers)
    })
    .await
    .map_err(|e| format!("OCR task failed: {e}"));
    match &result {
        Ok(Ok(_)) => set_status(&app, &status, true, "ready", "OCR models loaded"),
        Ok(Err(error)) => set_status(&app, &status, true, "error", error),
        Err(error) => set_status(&app, &status, true, "error", error),
    }
    result?
}

#[tauri::command]
async fn run_translation(
    app: AppHandle,
    blocks: Vec<OcrBlock>,
    source_language: String,
    target_language: String,
    translation_config: TranslationConfig,
    workers: State<'_, Workers>,
    status: State<'_, StatusState>,
) -> Result<TranslationResult, String> {
    let detail = format!("Translating {} block(s)", blocks.len());
    let ready_detail = format!("{source_language} → {target_language} loaded");
    set_status(&app, &status, false, "busy", &detail);
    let workers = Workers::clone(&workers);
    let result = tauri::async_runtime::spawn_blocking(move || {
        translate_blocks(blocks, &source_language, &target_language, &translation_config, &workers)
    })
    .await
    .map_err(|e| format!("Translation task failed: {e}"));
    match &result {
        Ok(Ok(_)) => set_status(&app, &status, false, "ready", &ready_detail),
        Ok(Err(error)) => set_status(&app, &status, false, "error", error),
        Err(error) => set_status(&app, &status, false, "error", error),
    }
    result?
}

#[tauri::command]
async fn install_translation_package(
    source_language: String,
    target_language: String,
    workers: State<'_, Workers>,
) -> Result<String, String> {
    let workers = Workers::clone(&workers);
    tauri::async_runtime::spawn_blocking(move || {
        let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("scripts")
            .join("install_argos_package.py");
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

#[tauri::command]
fn list_translation_packages(workers: State<'_, Workers>) -> Result<Vec<InstalledPackage>, String> {
    let value = call_worker(
        &workers.translation,
        serde_json::json!({ "action": "listPackages" }),
    )?;
    let packages = value
        .get("packages")
        .cloned()
        .ok_or("Installer did not return a package list")?;
    serde_json::from_value(packages).map_err(|e| format!("Invalid package list: {e}"))
}

#[tauri::command]
fn load_settings(app: AppHandle) -> Result<AppSettings, String> {
    let path = settings_path(&app)?;
    let stored: StoredSettings = std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let defaults = TranslationConfig::default();
    let saved = stored.translation_config.unwrap_or_default();
    let provider = if saved.provider.is_empty() {
        defaults.provider
    } else {
        saved.provider
    };
    Ok(AppSettings {
        source_language: stored.source_language,
        target_language: stored.target_language,
        live_mode: stored.live_mode,
        translation_config: TranslationConfig {
            api_key: load_api_key(&provider),
            provider,
            endpoint: if saved.endpoint.is_empty() { defaults.endpoint } else { saved.endpoint },
            model: if saved.model.is_empty() { defaults.model } else { saved.model },
        },
    })
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
    let path = settings_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create settings directory: {e}"))?;
    }
    let stored = StoredSettings::from(&settings);
    let json = serde_json::to_string_pretty(&stored)
        .map_err(|e| format!("Could not encode settings: {e}"))?;
    std::fs::write(path, json).map_err(|e| format!("Could not save settings: {e}"))?;
    save_api_key(&settings.translation_config.provider, &settings.translation_config.api_key)
}

#[tauri::command]
fn get_status(state: State<'_, StatusState>) -> WorkerStatus {
    state
        .0
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clone()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if std::env::args().any(|argument| argument == "--ocr-worker") {
        ocr::run_worker();
        return;
    }
    tauri::Builder::default()
        .setup(|app| {
            app.manage(SessionState::default());
            app.manage(ImageState::default());
            app.manage(LiveState::default());
            app.manage(StatusState::default());
            let handle = app.handle().clone();
            let status = StatusState::default();
            set_status(&handle, &status, true, "starting", "Starting OCR worker");
            set_status(&handle, &status, false, "starting", "Starting translation worker");
            let workers = Workers {
                ocr: spawn_worker("ocr_worker.rs", &handle, &status, true)?,
                translation: spawn_worker("translation_worker.py", &handle, &status, false)?,
            };
            app.manage(workers.clone());
            let show = MenuItem::with_id(app, "show", "Open Screen Translator", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            TrayIconBuilder::new()
                .tooltip("Screen Translator")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        if let Some(workers) = app.try_state::<Workers>() {
                            workers.shutdown();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                let window_for_event = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = window_for_event.hide();
                    }
                });
            }
            if let Some(overlay) = app.get_webview_window("overlay") {
                let _ = overlay.set_ignore_cursor_events(true);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_selection,
            get_session,
            start_live,
            end_overlay,
            get_status,
            prepare,
            run_ocr,
            run_translation,
            install_translation_package,
            list_translation_packages,
            load_settings,
            save_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running Screen Translator");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_file_omits_api_key() {
        let mut settings = AppSettings::default();
        settings.translation_config.api_key = "secret".to_owned();
        let json = serde_json::to_string(&StoredSettings::from(&settings)).unwrap();
        assert!(!json.contains("secret"));
        assert!(json.contains("\"provider\":\"local\""));
    }

    #[test]
    fn ocr_lines_merge_into_paragraphs() {
        let block = |id: &str, text: &str, x: f32, y: f32, w: f32, h: f32, confidence: f32| {
            OcrBlock {
                id: id.to_owned(),
                text: text.to_owned(),
                confidence,
                polygon: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
            }
        };
        let result = OcrResult {
            image_width: 400,
            image_height: 200,
            blocks: vec![
                block("a", "Use existing reviews,", 10.0, 10.0, 180.0, 20.0, 0.9),
                block("b", "testimonials and UGC.", 10.0, 34.0, 180.0, 20.0, 0.9),
                block("c", "-----", 10.0, 60.0, 40.0, 20.0, 0.9),
                block("d", "Separate column", 260.0, 10.0, 120.0, 20.0, 0.9),
                block("e", "noise", 10.0, 100.0, 180.0, 20.0, 0.1),
            ],
        };
        let grouped = group_ocr_blocks(result);
        assert_eq!(grouped.blocks.len(), 2);
        assert_eq!(
            grouped.blocks[0].text,
            "Use existing reviews, testimonials and UGC."
        );
        assert_eq!(grouped.blocks[0].polygon[0], [10.0, 10.0]);
        assert_eq!(grouped.blocks[0].polygon[2], [190.0, 54.0]);
        assert_eq!(grouped.blocks[1].text, "Separate column");
    }
}
