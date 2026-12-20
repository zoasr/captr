//! Live mode loop.
//!
//! `start_live` (command) starts `run_live_loop` on a `std::thread`, passing a
//! `LiveState::begin` generation. The loop exits when `is_current(generation)`
//! becomes false (`start_selection`, `start_live`, `end_overlay` call `begin`).
//! `LIVE_INTERVAL_MS=350`. Live frames are read from the target window's own pixmap,
//! located once by matching the frozen selection screenshot. The overlay is therefore
//! never hidden: no flicker, and its chips cannot enter the OCR frame.
//! `live-update` is emitted only when `result_signature` changes or after an error;
//! `live-error` is deduped. `worker-status` busy/ready/error is maintained.

use crate::capture::{
    TrackedRegion, calibrate_tracking, capture_tracked, encode_image, frame_signature,
    is_blank_signature,
};
use crate::ocr_pipeline::recognize_encoded;
use crate::state::{set_status, LiveState, StatusState, LIVE_INTERVAL_MS};
use crate::translation::translate_blocks;
use crate::types::{LiveUpdate, OverlaySession};
use crate::workers::Workers;
use image::DynamicImage;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Emit `live-error` once per distinct error string. `last_error` updated on emit.
pub fn report_live_error(app: &AppHandle, last_error: &mut Option<String>, error: String) {
    if last_error.as_deref() != Some(error.as_str()) {
        let _ = app.emit("live-error", error.clone());
        *last_error = Some(error);
    }
}

/// Live loop for `start_live`.
///
/// `rect` required (`OverlaySession.rect`). `generation` token. Capture failure/blank/
/// OCR/translation/encode failure: `set_status error`, `report_live_error`, sleep, retry;
/// `last_frame` unchanged. Frame dedup `last_frame`. `last_result` + `had_error` re-emit
/// after error. `set_status` OCR busy `Recognizing text`, ready `OCR models loaded`;
/// translation busy `Translating N block(s)`, ready `{source} → {target} loaded`.
/// `LiveUpdate` `recognized`,`translated`,`latencyMs`,`imageBase64`; `result_signature`.
pub fn run_live_loop(
    app: AppHandle,
    status: StatusState,
    workers: Workers,
    live: LiveState,
    generation: u64,
    session: OverlaySession,
    frozen: Option<DynamicImage>,
) {
    let rect = match session.rect {
        Some(rect) => rect,
        None => return,
    };
    let mut last_error: Option<String> = None;
    let mut last_frame: Option<Vec<u8>> = None;
    let mut last_result: Option<u64> = None;
    // Calibrate once per session (as documented): re-running it every frame
    // on failure captured + template-matched every window each iteration,
    // pinning a core and starving OCR. Failure permanently falls back to
    // monitor capture below.
    let mut tracked: Option<TrackedRegion> = frozen
        .as_ref()
        .and_then(|image| calibrate_tracking(image, rect).ok());
    loop {
        if !live.is_current(generation) {
            break;
        }
        // Paused: sleep before capture so no OCR/translation work happens
        // and the last chips stay frozen. An in-flight frame completes first.
        if live.is_paused() {
            std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
            continue;
        }
        let (crop, crop_rect) = loop {
            if !live.is_current(generation) {
                return;
            }
            if tracked.is_some() {
                match capture_tracked(tracked.as_ref().unwrap()) {
                    Ok(captured) => break captured,
                    Err(_) => tracked = None,
                }
            }
            // KDE may not enumerate X11 windows. Fall back to a monitor screenshot,
            // masking the overlay's DOM instead of hiding its window: no disappearance.
            // Broadcast (not overlay-only): the overlay-controls window must
            // mask itself too or it would be captured in the fallback frame.
            let _ = app.emit("capture-mask", ());
            std::thread::sleep(Duration::from_millis(40));
            let result = crate::capture::capture_monitor_region(rect);
            let _ = app.emit("capture-unmask", ());
            match result {
                Ok(captured) => break captured,
                Err(error) => {
                    set_status(&app, &status, true, "error", &error);
                    report_live_error(&app, &mut last_error, error);
                    std::thread::sleep(Duration::from_millis(LIVE_INTERVAL_MS));
                    continue;
                }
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
            &format!(
                "{} → {} loaded",
                session.source_language, session.target_language
            ),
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

// ponytail: block ids are fresh UUIDs per OCR call, so compare content instead.
/// `DefaultHasher` over block/translation counts + `text`, `translated`, truncated `(i32,i32)` polygon.
/// ponytail: block ids are fresh UUIDs per OCR call, so compare content instead.
pub fn result_signature(update: &LiveUpdate) -> u64 {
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
