//! Cropping, PNG base64 encoding, and frame signatures. Pure where possible.

use crate::types::Rect;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use image::{DynamicImage, ImageFormat};
use std::io::Cursor;

/// Clamp `rect` to image bounds; nonzero; `crop_imm`; return `(crop, Rect{x:0,y:0,…})`.
///
/// Error `"Selected rectangle is outside the captured image"`.
pub fn crop_region(image: &DynamicImage, rect: Rect) -> Result<(DynamicImage, Rect), String> {
	let x = rect.x.min(image.width());
	let y = rect.y.min(image.height());
	let width = rect.width.min(image.width() - x);
	let height = rect.height.min(image.height() - y);
	if width == 0 || height == 0 {
		return Err("Selected rectangle is outside the captured image".to_owned());
	}
	Ok((
		image.crop_imm(x, y, width, height),
		Rect {
			x: 0,
			y: 0,
			width,
			height,
		},
	))
}

/// PNG `ImageFormat::Png` + standard base64. Error `"Could not encode crop"`.
pub fn encode_image(image: &DynamicImage) -> Result<String, String> {
	let mut bytes = Cursor::new(Vec::new());
	image
		.write_to(&mut bytes, ImageFormat::Png)
		.map_err(|e| format!("Could not encode crop: {e}"))?;
	Ok(BASE64.encode(bytes.into_inner()))
}

/// `crop_region` + `encode_image`. Returns `(image_base64, crop_rect)`.
pub fn encode_crop(image: &DynamicImage, rect: Rect) -> Result<(String, Rect), String> {
	let (crop, crop_rect) = crop_region(image, rect)?;
	Ok((encode_image(&crop)?, crop_rect))
}

// ponytail: 64x64 luminance sample; exact match skips OCR, no tolerance for real text changes.
/// 64×64 luminance sample `(r*299+g*587+b*114)/1000`, 4-byte stride. `DynamicImage::as_bytes`.
/// `index=(y*width+x)*4`, `y`/`x` grid centers. `GRID=64`.
pub fn frame_signature(image: &DynamicImage) -> Vec<u8> {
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

/// Blank capture if all signature values `< 8`.
pub fn is_blank_signature(signature: &[u8]) -> bool {
	signature.iter().all(|&value| value < 8)
}
