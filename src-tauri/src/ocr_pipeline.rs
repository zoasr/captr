//! App-side OCR pipeline and line grouping.
//!
//! `recognize` crops + PNG-encodes + calls native OCR worker, then `group_ocr_blocks`.
//! `recognize_encoded` calls `action:"ocr"`, parses `OcrResult`, groups. OCR polygons
//! are crop-local. `group_ocr_blocks` normalizes text, filters noise, merges stacked
//! lines in one column, and rewrites polygon to union rectangle. Keep in sync with
//! `capture::image::crop_region` and worker crop logic. See `docs/IMPLEMENTATION_PLAN.md` M2.

use crate::capture::encode_crop;
use crate::types::{OcrBlock, OcrResult, Rect};
use crate::workers::{call_worker, protocol, Workers};
use image::DynamicImage;

/// Crop `rect`, PNG base64, call `recognize_encoded`. `rect` physical px primary-monitor.
pub fn recognize(
	image: &DynamicImage,
	rect: Rect,
	source_language: &str,
	workers: &Workers,
) -> Result<OcrResult, String> {
	let (image_base64, crop_rect) = encode_crop(image, rect)?;
	recognize_encoded(image_base64, crop_rect, source_language, workers)
}

/// Call native OCR worker with `action:"ocr"`, `imageBase64`, `rect`, `sourceLanguage`.
///
/// `crop_rect` from `crop_region`/`capture_window_region`; `imageBase64` PNG.
/// `Invalid OCR response` on shape mismatch. Applies `group_ocr_blocks`.
pub fn recognize_encoded(
	image_base64: String,
	crop_rect: Rect,
	source_language: &str,
	workers: &Workers,
) -> Result<OcrResult, String> {
	let value = call_worker(
		&workers.ocr,
		protocol::recognize(image_base64, crop_rect, source_language),
	)?;
	let result: OcrResult =
		serde_json::from_value(value).map_err(|e| format!("Invalid OCR response: {e}"))?;
	Ok(group_ocr_blocks(result))
}

// PNG base64 encoding for live frames is `capture::image::encode_image`; `recognize_encoded` consumes it.

/// Normalize OCR text: drop control chars + U+200B, collapse whitespace to single spaces.
pub fn normalize_ocr_text(text: &str) -> String {
	text.chars()
		.filter(|character| !character.is_control() && *character != '\u{200b}')
		.collect::<String>()
		.split_whitespace()
		.collect::<Vec<_>>()
		.join(" ")
}

/// Bounding box in crop-local pixels. `width`/`height` min 1.
#[derive(Clone, Copy)]
pub struct BoxBounds {
	/// Leftmost X.
	pub left: f32,
	/// Topmost Y.
	pub top: f32,
	/// Rightmost X.
	pub right: f32,
	/// Bottommost Y.
	pub bottom: f32,
}

impl BoxBounds {
	/// `None` if polygon empty. Includes first point + rest.
	pub fn of(block: &OcrBlock) -> Option<Self> {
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

	/// `(right-left).max(1)`.
	pub fn width(self) -> f32 {
		(self.right - self.left).max(1.0)
	}

	/// `(bottom-top).max(1)`.
	pub fn height(self) -> f32 {
		(self.bottom - self.top).max(1.0)
	}
}

/// Whether `next` is a following line in same column as `last`.
///
/// `gap=next.top-last.bottom`; `height=max(h1,h2)`; overlap `min(right)-max(left)`;
/// ratio `next.height()/last.height()`. `gap in [-0.35h,0.8h]`, `overlap >= min(w)*0.4`,
/// `ratio in [0.5,2.0]`.
pub fn lines_follow(last: BoxBounds, next: BoxBounds) -> bool {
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
/// Normalize, filter, sort, merge stacked lines; output union-rect polygons.
///
/// Drop `confidence < 0.3` and no alphanumeric. `normalize_ocr_text`. Sort top/left
/// `total_cmp`. `rposition(lines_follow)` grouping against last merged line; concat `' '`;
/// `confidence=min`; union bounds; polygon `[left,top],[right,top],[right,bottom],[left,bottom]`.
/// `image_width`/`image_height` preserved. Block ids not rewritten; native OCR emits fresh UUIDs.
pub fn group_ocr_blocks(result: OcrResult) -> OcrResult {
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
	lines.sort_by(|a, b| {
		a.1.top
			.total_cmp(&b.1.top)
			.then(a.1.left.total_cmp(&b.1.left))
	});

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

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn ocr_lines_merge_into_paragraphs() {
		let block =
			|id: &str, text: &str, x: f32, y: f32, w: f32, h: f32, confidence: f32| OcrBlock {
				id: id.to_owned(),
				text: text.to_owned(),
				confidence,
				polygon: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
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
