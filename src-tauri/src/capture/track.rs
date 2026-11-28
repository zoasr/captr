//! Locate the selected region inside a target window's own pixmap.
//!
//! Reading the window directly keeps captr's overlay out of the OCR frame without
//! ever hiding it (no flicker), and avoids Linux/Wayland's mismatched screenshot vs
//! window coordinate spaces: the selected patch from the frozen screenshot is matched
//! against each window image instead of converting coordinates.

use super::image::crop_region;
use crate::types::Rect;
use image::{DynamicImage, GenericImageView, imageops};
use xcap::Window;

const GRID_W: u32 = 24;
const GRID_H: u32 = 12;

fn grid(image: &DynamicImage, width: u32, height: u32) -> Vec<u8> {
    image
        .resize_exact(width, height, imageops::FilterType::Triangle)
        .to_luma8()
        .into_raw()
}

fn mean_diff(a: &[u8], b: &[u8]) -> u64 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (*x as i32 - *y as i32).unsigned_abs() as u64)
        .sum::<u64>()
        / a.len() as u64
}

/// Find `patch` in `image`; returns its rect in image pixels and mean luma error.
pub fn locate_patch(patch: &DynamicImage, image: &DynamicImage) -> Option<(Rect, u64)> {
    let (iw, ih) = image.dimensions();
    let mut best: Option<(Rect, u64)> = None;
    for &scale in &[1.0f32, 0.5, 2.0] {
        let pw = (patch.width() as f32 * scale).round().max(4.0) as u32;
        let ph = (patch.height() as f32 * scale).round().max(4.0) as u32;
        if pw > iw || ph > ih {
            continue;
        }
        let step = (pw / GRID_W).max(4).max(iw / 640).max(ih / 360).max(1);
        let sw = (iw / step).max(GRID_W + 1);
        let sh = (ih / step).max(GRID_H + 1);
        let big = grid(image, sw, sh);
        let small = grid(patch, GRID_W, GRID_H);
        for by in 0..=(sh - GRID_H) {
            for bx in 0..=(sw - GRID_W) {
                let mut total = 0u64;
                for gy in 0..GRID_H {
                    let row = ((by + gy) * sw + bx) as usize;
                    total += mean_diff(
                        &small[(gy * GRID_W) as usize..((gy + 1) * GRID_W) as usize],
                        &big[row..row + GRID_W as usize],
                    );
                }
                let mean = total / GRID_H as u64;
                if best.map_or(true, |(_, best_mean)| mean < best_mean) {
                    best = Some((
                        Rect {
                            x: bx * step,
                            y: by * step,
                            width: pw,
                            height: ph,
                        },
                        mean,
                    ));
                }
            }
        }
    }
    best
}

/// The window id and the crop of the selected region inside its own pixels.
#[derive(Clone, Copy)]
pub struct TrackedRegion {
    pub window_id: u32,
    pub rect: Rect,
}

pub fn is_own_window(window: &Window) -> bool {
    let own_pid = std::process::id();
    if window.pid().map(|pid| pid == own_pid).unwrap_or(false) {
        return true;
    }
    let title = window.title().unwrap_or_default();
    if matches!(title.as_str(), "Translation overlay" | "Screen Translator") {
        return true;
    }
    let class = window.app_name().unwrap_or_default().to_lowercase();
    class.contains("screen translator")
        || class.contains("screentranslator")
        || class.contains("captr")
}

/// Find the window whose pixmap best matches the selection. Called once per live session.
pub fn calibrate_tracking(frozen: &DynamicImage, rect: Rect) -> Result<TrackedRegion, String> {
    let (patch, _) = crop_region(frozen, rect)?;
    let mut best: Option<(u32, Rect, u64)> = None;
    let mut candidates = 0;
    for window in Window::all().map_err(|e| format!("Could not enumerate windows: {e}"))? {
        if is_own_window(&window) || window.is_minimized().unwrap_or(true) {
            continue;
        }
        candidates += 1;
        let image = match window.capture_image() {
            Ok(image) => DynamicImage::ImageRgba8(image),
            Err(error) => {
                eprintln!("[track] window {} capture failed: {error}", window.id().unwrap_or(0));
                continue;
            }
        };
        if let Some((location, mean)) = locate_patch(&patch, &image) {
            eprintln!(
                "[track] window {} {}x{} match at ({},{}) score {mean}",
                window.id().unwrap_or(0),
                image.width(),
                image.height(),
                location.x,
                location.y
            );
            if best.as_ref().map_or(true, |(_, _, best_mean)| mean < *best_mean) {
                if let Ok(id) = window.id() {
                    best = Some((id, location, mean));
                }
            }
        }
    }
    eprintln!("[track] {candidates} candidate window(s), patch {}x{}", patch.width(), patch.height());
    let (window_id, rect, _) =
        best.ok_or_else(|| "No application window matches the selection".to_owned())?;
    Ok(TrackedRegion { window_id, rect })
}

/// Crops the tracked window's own pixmap. The overlay is never part of this frame.
pub fn capture_tracked(tracked: &TrackedRegion) -> Result<(DynamicImage, Rect), String> {
    let window = Window::all()
        .map_err(|e| format!("Could not enumerate windows: {e}"))?
        .into_iter()
        .find(|window| window.id().ok() == Some(tracked.window_id))
        .ok_or("Tracked window is no longer available")?;
    let image = DynamicImage::ImageRgba8(
        window
            .capture_image()
            .map_err(|e| format!("Window capture failed: {e}"))?,
    );
    crop_region(&image, tracked.rect)
}
