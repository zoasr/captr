//! Live capture of the app window under a selection.
//!
//! ponytail: capture the app window under the selection. XCap excludes our own process's
//! windows, so overlay chips and toolbar can never leak into a live frame.

use super::image::crop_region;
use crate::types::Rect;
use image::DynamicImage;
use xcap::{Monitor, Window};

/// Capture the app window containing `rect`, crop to `rect`, return `(crop, size_rect)`.
///
/// `rect` primary-monitor physical px; window bounds screen px. Finds non-minimized
/// window containing selection center (`center_x/y`). XCap upscales DPI-unaware windows;
/// maps screen→capture with `scale_x/y`. `left<0 || top<0` → `"Selection extends outside…"`.
/// `size_rect` is `Rect{x:0,y:0,width,height}` of crop. Errors `No primary monitor found`,
/// `Could not enumerate windows`, `No application window under the selection`,
/// `Window capture failed`. Used by `run_live_loop`.
pub fn capture_window_region(rect: Rect) -> Result<(DynamicImage, Rect), String> {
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
		window
			.capture_image()
			.map_err(|e| format!("Window capture failed: {e}"))?,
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
	let size = Rect {
		x: 0,
		y: 0,
		width: crop.width(),
		height: crop.height(),
	};
	Ok((crop, size))
}
