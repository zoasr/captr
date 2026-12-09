//! Local Argos translation via ct2rs (CTranslate2), ported from
//! the former Python translation worker (`translator_for`, `translate_local`,
//! `clean_text`). Sentence splitting is the same punctuation heuristic the
//! Python worker uses instead of stanza.
//!
//! Memory: at most two models stay resident (a direct pair, or the two legs of
//! an `en` pivot). Requesting a third distinct pair exits the process — the
//! Rust host pool restarts the worker and retries the request fresh, exactly
//! like the Python worker's `sys.exit(0)` when switching pairs.

use super::packages;
use ct2rs::tokenizers::sentencepiece::Tokenizer;
use ct2rs::{Config, Translator};

type LocalTranslator = Translator<Tokenizer>;
const MAX_RESIDENT_MODELS: usize = 2;
/// Sentence pieces longer than this are hard-split (ct2rs caps input length).
const MAX_PIECE_CHARS: usize = 1000;

/// Resident ct2rs translators keyed by (source, target) pair.
pub struct LocalModels {
	cache: Vec<((String, String), LocalTranslator)>,
}

impl LocalModels {
	pub fn new() -> Self {
		Self { cache: Vec::new() }
	}

	/// Load (or reuse) the pair's model and force sentencepiece/model load.
	pub fn warm(&mut self, source: &str, target: &str) -> Result<(), String> {
		let translator = self.translator(source, target)?;
		translator
			.translate_batch(&["a"], &Default::default(), None)
			.map_err(|e| e.to_string())?;
		Ok(())
	}

	/// Translate texts, preserving input order/count. Batches all sentences of
	/// all texts into one ct2rs call per pivot leg.
	pub fn translate_texts(
		&mut self,
		texts: &[String],
		source: &str,
		target: &str,
	) -> Result<Vec<String>, String> {
		let legs = resolve_legs(source, target)?;
		let mut current: Vec<String> = texts.to_vec();
		for (leg_source, leg_target) in legs {
			current = self.translate_leg(&current, &leg_source, &leg_target)?;
		}
		Ok(current)
	}

	fn translate_leg(
		&mut self,
		texts: &[String],
		source: &str,
		target: &str,
	) -> Result<Vec<String>, String> {
		// Flatten sentences (remembering per-text counts), translate in one batch.
		let mut sentences: Vec<String> = Vec::new();
		let mut counts: Vec<usize> = Vec::with_capacity(texts.len());
		for text in texts {
			let pieces = split_sentences(text);
			counts.push(pieces.len());
			sentences.extend(pieces);
		}
		if sentences.is_empty() {
			return Ok(texts.to_vec());
		}
		let translator = self.translator(source, target)?;
		let options = ct2rs::TranslationOptions {
			beam_size: 5,
			..Default::default()
		};
		let results = translator
			.translate_batch(&sentences, &options, None)
			.map_err(|e| e.to_string())?;
		let mut iter = results.into_iter().map(|(text, _)| text);
		Ok(counts
			.into_iter()
			.map(|count| {
				(0..count)
					.filter_map(|_| iter.next())
					.collect::<Vec<_>>()
					.join(" ")
			})
			.collect())
	}

	fn translator(&mut self, source: &str, target: &str) -> Result<&LocalTranslator, String> {
		if let Some(pos) = self
			.cache
			.iter()
			.position(|((s, t), _)| s == source && t == target)
		{
			return Ok(&self.cache[pos].1);
		}
		if self.cache.len() >= MAX_RESIDENT_MODELS {
			// Host restarts us and retries with only the requested pair(s) loaded.
			eprintln!("translation worker: model cache full, exiting for restart");
			std::process::exit(0);
		}
		let translator = load_translator(source, target)?;
		self.cache.push(((source.to_owned(), target.to_owned()), translator));
		Ok(&self.cache.last().expect("just pushed").1)
	}
}

/// Direct pair if installed, else pivot src->en->tgt, else the Python worker's
/// missing-package error for the direct pair.
fn resolve_legs(source: &str, target: &str) -> Result<Vec<(String, String)>, String> {
	if packages::package_dir(source, target)
		.join("sentencepiece.model")
		.is_file()
	{
		return Ok(vec![(source.to_owned(), target.to_owned())]);
	}
	if source != "en"
		&& target != "en"
		&& packages::package_dir(source, "en")
			.join("sentencepiece.model")
			.is_file()
		&& packages::package_dir("en", target)
			.join("sentencepiece.model")
			.is_file()
	{
		return Ok(vec![
			(source.to_owned(), "en".to_owned()),
			("en".to_owned(), target.to_owned()),
		]);
	}
	Err(format!(
		"Missing installed language package: {source} -> {target}. Install it from Translation options."
	))
}

fn load_translator(source: &str, target: &str) -> Result<LocalTranslator, String> {
	let dir = packages::package_dir(source, target);
	let spm = dir.join("sentencepiece.model");
	let tokenizer =
		Tokenizer::from_file(&spm, &spm).map_err(|e| format!("Could not load tokenizer: {e}"))?;
	Translator::with_tokenizer(dir.join("model"), tokenizer, &Config::default())
		.map_err(|e| format!("Could not load Argos model {source} -> {target}: {e}"))
}

/// Python `clean_text`: HTML-unescape, collapse whitespace, trim.
pub fn clean_text(text: &str) -> String {
	html_unescape(text).split_whitespace().collect::<Vec<_>>().join(" ")
}

fn html_unescape(text: &str) -> String {
	if !text.contains('&') {
		return text.to_owned();
	}
	let mut out = String::with_capacity(text.len());
	let mut rest = text;
	while let Some(start) = rest.find('&') {
		out.push_str(&rest[..start]);
		let tail = &rest[start..];
		let Some(end) = tail.find(';') else {
			out.push_str(tail);
			break;
		};
		let entity = &tail[1..end];
		let decoded = match entity {
			"amp" => Some('&'),
			"lt" => Some('<'),
			"gt" => Some('>'),
			"quot" => Some('"'),
			"apos" => Some('\''),
			_ => parse_char_ref(entity),
		};
		match decoded {
			Some(c) => out.push(c),
			None => out.push_str(&tail[..=end]),
		}
		rest = &tail[end + 1..];
	}
	out.push_str(rest);
	out
}

fn parse_char_ref(entity: &str) -> Option<char> {
	let digits = entity.strip_prefix('#')?;
	let code = if let Some(hex) = digits.strip_prefix('x').or_else(|| digits.strip_prefix('X')) {
		u32::from_str_radix(hex, 16).ok()?
	} else {
		digits.parse().ok()?
	};
	char::from_u32(code)
}

/// Python stub split `(?<=[.!?。！？])\s+`: break after terminal punctuation
/// when followed by whitespace (or end of text). Pieces over
/// [`MAX_PIECE_CHARS`] are hard-split at a preceding space.
pub fn split_sentences(text: &str) -> Vec<String> {
	let mut sentences = Vec::new();
	let mut current = String::new();
	let mut chars = text.chars().peekable();
	while let Some(c) = chars.next() {
		current.push(c);
		if matches!(c, '.' | '!' | '?' | '。' | '！' | '？') {
			match chars.peek() {
				None => {}
				Some(&next) if next.is_whitespace() => {
					while chars.peek().is_some_and(|n| n.is_whitespace()) {
						chars.next();
					}
					push_piece(&mut sentences, &mut current);
				}
				_ => {}
			}
		}
	}
	push_piece(&mut sentences, &mut current);
	sentences
}

fn push_piece(sentences: &mut Vec<String>, current: &mut String) {
	let piece = current.trim();
	if piece.is_empty() {
		current.clear();
		return;
	}
	// Hard-split oversized pieces at the last space within the limit.
	let mut rest = piece;
	while rest.chars().count() > MAX_PIECE_CHARS {
		let split_at = rest
			.char_indices()
			.filter(|(i, _)| *i <= MAX_PIECE_CHARS)
			.filter_map(|(i, c)| if c == ' ' { Some(i) } else { None })
			.last()
			.unwrap_or(MAX_PIECE_CHARS);
		let (head, tail) = rest.split_at(split_at);
		sentences.push(head.trim().to_owned());
		rest = tail.trim_start();
	}
	sentences.push(rest.to_owned());
	current.clear();
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn splits_on_terminal_punctuation() {
		assert_eq!(
			split_sentences("One. Two? Three！ Four"),
			vec!["One.", "Two?", "Three！", "Four"]
		);
		assert_eq!(split_sentences("No spaces.Here"), vec!["No spaces.Here"]);
		assert_eq!(split_sentences("  padded  "), vec!["padded"]);
	}

	#[test]
	fn cleans_html_and_whitespace() {
		assert_eq!(clean_text("Tom &amp; Jerry&#39;s\n  show"), "Tom & Jerry's show");
		assert_eq!(clean_text("&lt;tag&gt; &#x41;"), "<tag> A");
		assert_eq!(clean_text("&unknown; kept"), "&unknown; kept");
	}
}
