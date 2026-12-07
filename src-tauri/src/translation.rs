//! Translation worker calls.

use crate::types::{OcrBlock, TranslationConfig, TranslationResult};
use crate::workers::{call_worker, protocol, Workers};

/// Translate OCR blocks via the native translation worker (`--translation-worker`).
///
/// `action:"translate"`, `blocks`, `sourceLanguage`, `targetLanguage`, `translationConfig`.
/// `translationConfig.provider` `local|openai|libretranslate`; `apiKey` keychain-loaded.
/// `Invalid translation response` on shape mismatch. Returns `TranslationResult`.
pub fn translate_blocks(
	blocks: Vec<OcrBlock>,
	source_language: &str,
	target_language: &str,
	config: &TranslationConfig,
	workers: &Workers,
) -> Result<TranslationResult, String> {
	let value = call_worker(
		&workers.translation,
		protocol::translate(blocks, source_language, target_language, config),
	)?;
	serde_json::from_value(value).map_err(|e| format!("Invalid translation response: {e}"))
}
