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

/// Gross-mismatch cutoff (mean luma diff, 0-255). Above this the patch likely
/// scrolled or changed since selection, so calibration fails and live mode
/// falls back to capturing the selected rect from the monitor instead of
/// tracking a wrong location.
const MAX_MATCH_MEAN: u64 = 40;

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

/// Best `(bx, by, mean luma error)` for template `small` (gw×gh) over the
/// inclusive cell ranges in grid `big` (bw cells wide).
fn search_grid(
    big: &[u8],
    bw: u32,
    small: &[u8],
    gw: u32,
    gh: u32,
    bx0: u32,
    bx1: u32,
    by0: u32,
    by1: u32,
) -> Option<(u32, u32, u64)> {
    let mut best: Option<(u32, u32, u64)> = None;
    for by in by0..=by1 {
        for bx in bx0..=bx1 {
            let mut total = 0u64;
            for gy in 0..gh {
                let row = ((by + gy) * bw + bx) as usize;
                total += mean_diff(
                    &small[(gy * gw) as usize..((gy + 1) * gw) as usize],
                    &big[row..row + gw as usize],
                );
            }
            let mean = total / gh.max(1) as u64;
            if best.map_or(true, |(_, _, best_mean)| mean < best_mean) {
                best = Some((bx, by, mean));
            }
        }
    }
    best
}

/// Find `patch` in `image`; returns its rect in image pixels and mean luma error.
///
/// The downscaled template must keep the patch's aspect: with a fixed 24×12
/// grid the searched slice is `24*step × 12*step` px, which only equals the
/// patch for a 2:1 selection — any other aspect matched a shorter slice and
/// locked onto a shifted location. So the template cell count derives from
/// `pw`/`ph` at one shared `step` (square cells in both grids), and the coarse
/// winner is refined on a finer grid so the result is not quantized to `step`.
pub fn locate_patch(patch: &DynamicImage, image: &DynamicImage) -> Option<(Rect, u64)> {
    let (iw, ih) = image.dimensions();
    let mut best: Option<(Rect, u64, u32)> = None;
    for &scale in &[1.0f32, 0.5, 2.0] {
        let pw = (patch.width() as f32 * scale).round().max(4.0) as u32;
        let ph = (patch.height() as f32 * scale).round().max(4.0) as u32;
        if pw > iw || ph > ih {
            continue;
        }
        let step = (pw / 32)
            .max(ph / 24)
            .max(iw / 640)
            .max(ih / 360)
            .max(1);
        let (sw, sh) = (iw / step, ih / step);
        let (gw, gh) = (
            ((pw + step / 2) / step).max(2),
            ((ph + step / 2) / step).max(2),
        );
        if sw < gw || sh < gh {
            continue;
        }
        let big = grid(image, sw, sh);
        let small = grid(patch, gw, gh);
        if let Some((bx, by, mean)) = search_grid(&big, sw, &small, gw, gh, 0, sw - gw, 0, sh - gh)
        {
            if best.map_or(true, |(_, best_mean, _)| mean < best_mean) {
                best = Some((
                    Rect {
                        x: bx * step,
                        y: by * step,
                        width: pw,
                        height: ph,
                    },
                    mean,
                    step,
                ));
            }
        }
        // ponytail: scale 1.0 is the only candidate when it fits. Mean errors
        // across scales are not comparable — a squashed template averages
        // away misalignment and spuriously wins (half-size crop, ×2 chips).
        // Other scales exist only for pixmaps at a different resolution than
        // the screenshot, where 1.0 cannot fit at all; a poor 1.0 mean is
        // rejected by calibrate's cutoff and falls back to monitor capture.
        if scale == 1.0 && best.is_some() {
            break;
        }
    }
    let (mut rect, mut mean, step) = best?;
    // Refine around the coarse winner at step/8 so placement is not off by
    // up to a whole coarse cell.
    let fine = (step / 8).max(1);
    if fine < step {
        let (bw, bh) = (iw / fine, ih / fine);
        let (gw, gh) = (
            ((rect.width + fine / 2) / fine).max(2),
            ((rect.height + fine / 2) / fine).max(2),
        );
        if bw >= gw && bh >= gh {
            let big = grid(image, bw, bh);
            let small = grid(patch, gw, gh);
            let (cx, cy) = (rect.x / fine, rect.y / fine);
            // Local refinement only: ±2 coarse cells around the winner. (This
            // previously covered every possible offset at fine resolution —
            // billions of comparisons per window, pinning a CPU core.)
            let radius_x = (2 * step) / fine + 1;
            let radius_y = (2 * step) / fine + 1;
            if let Some((bx, by, refined_mean)) = search_grid(
                &big,
                bw,
                &small,
                gw,
                gh,
                cx.saturating_sub(radius_x),
                (cx + radius_x).min(bw - gw),
                cy.saturating_sub(radius_y),
                (cy + radius_y).min(bh - gh),
            ) {
                rect.x = bx * fine;
                rect.y = by * fine;
                mean = refined_mean;
            }
        }
    }
    Some((rect, mean))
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
    if matches!(title.as_str(), "Translation overlay" | "Captr") {
        return true;
    }
    let class = window.app_name().unwrap_or_default().to_lowercase();
    class.contains("captr")
}

/// Find the window whose pixmap best matches the selection. Called once per live session.
pub fn calibrate_tracking(frozen: &DynamicImage, rect: Rect) -> Result<TrackedRegion, String> {
    let (patch, _) = crop_region(frozen, rect)?;
    let mut best: Option<(u32, Rect, u64)> = None;
    let mut candidates = 0;
    let mut windows = Window::all().map_err(|e| format!("Could not enumerate windows: {e}"))?;
    // Only windows actually containing the selection can match (the patch was
    // selected inside one) — capturing + template-matching every window on
    // screen was seconds of CPU per calibration. Bounds are checked with a
    // margin for coordinate-space differences; if nothing contains the
    // selection center (e.g. Wayland), fall back to all windows.
    let center = (
        rect.x as i32 + (rect.width / 2) as i32,
        rect.y as i32 + (rect.height / 2) as i32,
    );
    let contains_selection = |window: &Window| -> bool {
        match (window.x(), window.y(), window.width(), window.height()) {
            (Ok(wx), Ok(wy), Ok(ww), Ok(wh)) => {
                let pad_x = ((ww as i32) * 15 / 100).max(16);
                let pad_y = ((wh as i32) * 15 / 100).max(16);
                center.0 >= wx - pad_x
                    && center.0 <= wx + ww as i32 + pad_x
                    && center.1 >= wy - pad_y
                    && center.1 <= wy + wh as i32 + pad_y
            }
            _ => false,
        }
    };
    if windows
        .iter()
        .any(|w| !is_own_window(w) && !w.is_minimized().unwrap_or(true) && contains_selection(w))
    {
        windows.retain(|w| contains_selection(w));
    }
    for window in windows {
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
    let (window_id, rect, _) = best
        .filter(|(_, _, mean)| *mean <= MAX_MATCH_MEAN)
        .ok_or_else(|| "No application window matches the selection".to_owned())?;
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic per-8px-block pattern: every location looks different,
    /// like text does, so a match at the wrong place cannot score well.
    fn pattern_image(width: u32, height: u32) -> DynamicImage {
        let mut img = image::GrayImage::new(width, height);
        for y in 0..height {
            for x in 0..width {
                let mut h = (x / 8)
                    .wrapping_mul(0x9E37_79B1)
                    ^ (y / 8).wrapping_mul(0x85EB_CA6B);
                h ^= h >> 13;
                h = h.wrapping_mul(0xC2B2_AE35);
                h ^= h >> 16;
                img.put_pixel(x, y, image::Luma([30 + (h % 200) as u8]));
            }
        }
        DynamicImage::ImageLuma8(img)
    }

    fn assert_locates(image: &DynamicImage, x: u32, y: u32, w: u32, h: u32) {
        let patch = image.crop_imm(x, y, w, h);
        let (rect, mean) = locate_patch(&patch, image).expect("patch should match");
        assert_eq!((rect.width, rect.height), (w, h));
        assert!(
            rect.x.abs_diff(x) <= 8 && rect.y.abs_diff(y) <= 8,
            "patch at ({x},{y}) {w}x{h} located at ({},{}) mean {mean}",
            rect.x,
            rect.y
        );
    }

    #[test]
    fn locates_patch_with_non_wide_aspect() {
        // 240x200 is nowhere near the old fixed 2:1 template; it located ~150px off.
        let image = pattern_image(480, 360);
        assert_locates(&image, 120, 90, 240, 200);
    }

    #[test]
    fn locates_near_window_sized_patch_at_native_scale() {
        // Regression: patch 1903x918 in a 1922x1041 window — scale 1.0 has a
        // single coarse candidate, and the squashed 0.5x template spuriously
        // scored lower, cropping half the selection (chips at 2x width).
        let image = pattern_image(480, 360);
        assert_locates(&image, 16, 24, 460, 330);
    }

    #[test]
    fn locates_wide_patch() {
        let image = pattern_image(480, 360);
        assert_locates(&image, 60, 200, 300, 120);
    }
}
