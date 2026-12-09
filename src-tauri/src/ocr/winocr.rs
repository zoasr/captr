//! Windows.Media.Ocr fast path (Windows only). One native `RecognizeAsync`
//! call per crop replaces ppocr when the OS OCR language pack for the source
//! language is installed; otherwise `create` returns `None` and the caller
//! falls back to ppocr. Measured headless vs ppocr-release: ~81ms vs ~2.9s on
//! a 751x630 UI screenshot, ~93ms vs ~330ms on a 490x303 Arabic sample.
//! Accuracy is slightly worse than ppocr on small code-heavy text and better
//! for Arabic (ppocr-rs returns Arabic reversed and fragmented long lines).

use std::future::{Future, IntoFuture};
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll, Wake};

use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::{OcrEngine, OcrLine, OcrWord};


/// One recognized line in crop coordinates (pixels).
pub struct WinBlock {
	pub text: String,
	pub left: f32,
	pub top: f32,
	pub right: f32,
	pub bottom: f32,
}

/// Map Captr language code to a Windows OCR BCP-47 tag. `""` = no mapping
/// (caller falls back to ppocr). Keep in sync with `LANGUAGES` in
/// `src/constants.ts` and `model_key` in `engine.rs`.
pub fn tag_for(language: &str) -> &'static str {
	match language {
		"en" => "en-US",
		"ja" => "ja-JP",
		"zh" => "zh-CN",
		"zh-cht" => "zh-TW",
		"ko" => "ko-KR",
		"ar" => "ar-SA",
		"fr" => "fr-FR",
		"de" => "de-DE",
		"es" => "es-ES",
		"ru" => "ru-RU",
		"it" => "it-IT",
		"pt" => "pt-BR",
		"hi" => "hi-IN",
		"tr" => "tr-TR",
		_ => "",
	}
}

/// RTL scripts: `OcrLine.Text` joins words left-to-right, which reverses
/// Arabic/Hebrew/Persian/Urdu sentences. Rebuild from words sorted by x desc.
fn is_rtl(tag: &str) -> bool {
	tag.starts_with("ar") || tag.starts_with("fa") || tag.starts_with("he") || tag.starts_with("ur")
}

/// Create an engine for `language` if its OCR pack is installed. `None` =
/// unsupported/missing pack (caller uses ppocr). Cheap (~1-10ms) because the
/// OS caches loaded engines, but callers cache the result anyway.
pub fn create(language: &str) -> Option<OcrEngine> {
	let tag = tag_for(language);
	if tag.is_empty() {
		return None;
	}
	let lang = match Language::CreateLanguage(&HSTRING::from(tag)) {
		Ok(lang) => lang,
		Err(error) => {
			eprintln!("[ocr] windows ocr: CreateLanguage({tag}) failed: {error}");
			return None;
		}
	};
	match OcrEngine::IsLanguageSupported(&lang) {
		Ok(true) => {}
		Ok(false) => return None,
		Err(error) => {
			eprintln!("[ocr] windows ocr: IsLanguageSupported({tag}) failed: {error}");
			return None;
		}
	}
	match OcrEngine::TryCreateFromLanguage(&lang) {
		Ok(engine) => Some(engine),
		Err(error) => {
			eprintln!("[ocr] windows ocr: TryCreateFromLanguage({tag}) failed: {error}");
			None
		}
	}
}

/// Recognize one RGB crop. Upscales 1.5x like PowerToys Text Extractor when
/// it fits `MaxImageDimension` (helps small text), maps rects back to crop
/// coordinates. Errors are stringified (caller falls back to ppocr).
pub fn recognize(
	engine: &OcrEngine,
	tag: &str,
	crop: &image::RgbImage,
) -> Result<Vec<WinBlock>, String> {
	let (w, h) = (crop.width(), crop.height());
	let scale = scaledown_scale(w, h);
	let scaled_w = (w as f32 * scale).round().max(1.0) as u32;
	let scaled_h = (h as f32 * scale).round().max(1.0) as u32;
	let resized;
	let rgb: &image::RgbImage = if scaled_w == w && scaled_h == h {
		crop
	} else {
		resized = image::imageops::resize(
			crop,
			scaled_w,
			scaled_h,
			image::imageops::FilterType::CatmullRom,
		);
		&resized
	};
	// RGB -> BGRA bytes for SoftwareBitmap.
	let mut bgra = Vec::with_capacity((scaled_w * scaled_h * 4) as usize);
	for pixel in rgb.pixels() {
		bgra.extend_from_slice(&[pixel[2], pixel[1], pixel[0], 255]);
	}
	// `Buffer` does not expose IMemoryBufferByteAccess to the windows crate
	// (cast fails E_NOINTERFACE); DataWriter hands back a ready IBuffer.
	let writer =
		windows::Storage::Streams::DataWriter::new().map_err(|e| format!("datawriter: {e}"))?;
	writer
		.WriteBytes(&bgra)
		.map_err(|e| format!("buffer write: {e}"))?;
	let buffer = writer
		.DetachBuffer()
		.map_err(|e| format!("buffer detach: {e}"))?;
	let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
		&buffer,
		BitmapPixelFormat::Bgra8,
		scaled_w as i32,
		scaled_h as i32,
	)
	.map_err(|e| format!("create bitmap: {e}"))?;
	let result = block_on(
		engine
			.RecognizeAsync(&bitmap)
			.map_err(|e| format!("recognize-async start: {e}"))?
			.into_future(),
	)
	.map_err(|e| format!("recognize-async: {e}"))?;
	let lines = result
		.Lines()
		.map_err(|e| format!("result lines: {e}"))?;
	let rtl = is_rtl(tag);
	let mut blocks = Vec::new();
	for i in 0..lines.Size().map_err(|e| e.to_string())? {
		let line = lines.GetAt(i).map_err(|e| e.to_string())?;
		if let Some(block) = line_block(&line, rtl, scale) {
			blocks.push(block);
		}
	}
	Ok(blocks)
}

/// 1.5x upscale like PowerToys, capped at the engine's 10000px limit.
fn scaledown_scale(w: u32, h: u32) -> f32 {
	let max_dim = w.max(h) as f32;
	if max_dim <= 0.0 {
		return 1.0;
	}
	(1.5f32).min(10000.0 / max_dim).max(1.0)
}

fn line_block(line: &OcrLine, rtl: bool, scale: f32) -> Option<WinBlock> {
	let words_view = line.Words().ok()?;
	let mut words: Vec<OcrWord> = Vec::new();
	for i in 0..words_view.Size().ok()? {
		words.push(words_view.GetAt(i).ok()?);
	}
	if words.is_empty() {
		return None;
	}
	let rects: Vec<(f32, f32, f32, f32)> = words
		.iter()
		.map(|word| {
			let r = word.BoundingRect().unwrap_or_default();
			(r.X, r.Y, r.X + r.Width, r.Y + r.Height)
		})
		.collect();
	let (mut left, mut top) = (f32::MAX, f32::MAX);
	let (mut right, mut bottom) = (0.0f32, 0.0f32);
	for &(x0, y0, x1, y1) in &rects {
		left = left.min(x0);
		top = top.min(y0);
		right = right.max(x1);
		bottom = bottom.max(y1);
	}
	let text = if rtl {
		let mut sorted: Vec<usize> = (0..words.len()).collect();
		sorted.sort_by(|&a, &b| rects[b].0.partial_cmp(&rects[a].0).unwrap_or(std::cmp::Ordering::Equal));
		sorted
			.iter()
			.filter_map(|&i| words[i].Text().ok().map(|t| t.to_string_lossy()))
			.collect::<Vec<_>>()
			.join(" ")
	} else {
		line.Text().ok()?.to_string_lossy()
	};
	if text.trim().is_empty() {
		return None;
	}
	Some(WinBlock {
		text,
		left: left / scale,
		top: top / scale,
		right: right / scale,
		bottom: bottom / scale,
	})
}

struct ThreadWaker(std::thread::Thread);
impl Wake for ThreadWaker {
	fn wake(self: Arc<Self>) {
		self.0.unpark();
	}
}

/// Minimal block_on for WinRT futures: their completion callback unparks us.
fn block_on<F: Future>(fut: F) -> F::Output {
	let mut fut: Pin<Box<F>> = Box::pin(fut);
	let waker = Arc::new(ThreadWaker(std::thread::current())).into();
	let mut cx = Context::from_waker(&waker);
	loop {
		match fut.as_mut().poll(&mut cx) {
			Poll::Ready(v) => return v,
			// ponytail: no timeout; a hung engine would hang the worker (call_worker restart-on-death is the backstop).
			Poll::Pending => std::thread::park(),
		}
	}
}
