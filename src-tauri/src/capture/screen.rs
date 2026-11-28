//! Primary-monitor capture.

use super::image::crop_region;
use crate::types::{CaptureResult, Rect};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use image::{DynamicImage, ImageFormat};
use std::io::Cursor;
use xcap::Monitor;

/// Capture the primary monitor.
///
/// `Monitor::all`, find `is_primary`, `capture_image`, `DynamicImage::ImageRgba8`.
/// Returns `(image, monitor_x, monitor_y)`; errors `Could not enumerate displays`,
/// `No primary monitor found`, `Screen capture failed`. Monitor origin is physical px.
pub fn capture_screen() -> Result<(DynamicImage, i32, i32), String> {
	let monitors = Monitor::all().map_err(|e| format!("Could not enumerate displays: {e}"))?;
	let monitor = monitors
		.into_iter()
		.find(|m| m.is_primary().unwrap_or(false))
		.ok_or("No primary monitor found")?;
	let x = monitor.x().map_err(|e| e.to_string())?;
	let y = monitor.y().map_err(|e| e.to_string())?;
	let image = monitor
		.capture_image()
		.map_err(|e| format!("Screen capture failed: {e}"))?;
	Ok((DynamicImage::ImageRgba8(image), x, y))
}

/// Capture the primary monitor and crop to `rect` (same pixel space as selection).
pub fn capture_monitor_region(rect: Rect) -> Result<(DynamicImage, Rect), String> {
	let (full, _, _) = capture_screen()?;
	crop_region(&full, rect)
}

/// Capture primary monitor, PNG+base64 `CaptureResult`, and original `DynamicImage`.
///
/// `CaptureResult.imageBase64` PNG; width/height physical; monitor_x/y origin.
/// Error `Could not encode screenshot`. Used by `start_selection`.
pub fn capture_primary_monitor() -> Result<(CaptureResult, DynamicImage), String> {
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
