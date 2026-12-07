//! Native translation worker: `captr.exe --translation-worker` re-exec serving
//! the same newline-delimited JSON protocol as the former Python worker
//! (`warm` / `translate` / `listPackages`, one `{"error": …}` line per failure,
//! stdout machine-only). Local Argos via ct2rs (`local`), cloud providers via
//! HTTP (`cloud`), package storage/download (`packages`).
//! See docs/PACKAGING_PLAN.md Phase 1.

pub mod cloud;
pub mod local;
pub mod packages;

use crate::types::TranslationConfig;
use local::{clean_text, LocalModels};
use serde_json::Value;
use std::io::{BufRead, Write};

/// Production loop. `local` models stay resident across requests (max 2 pairs;
/// see `local::LocalModels` for the restart-on-third-pair behavior).
pub fn run() {
	let stdin = std::io::stdin();
	let mut stdout = std::io::stdout();
	let mut models = LocalModels::new();
	for line in stdin.lock().lines() {
		let Ok(line) = line else { break };
		let line = line.trim();
		if line.is_empty() {
			continue;
		}
		let response = match serde_json::from_str::<Value>(line) {
			Ok(request) => match handle(&request, &mut models) {
				Ok(value) => value,
				Err(error) => serde_json::json!({ "error": error }),
			},
			Err(error) => serde_json::json!({ "error": error.to_string() }),
		};
		if writeln!(stdout, "{response}").is_err() {
			break;
		}
		let _ = stdout.flush();
	}
}

fn handle(request: &Value, models: &mut LocalModels) -> Result<Value, String> {
	let action = request
		.get("action")
		.and_then(|v| v.as_str())
		.unwrap_or_default();

	if action == "listPackages" {
		let packages = serde_json::to_value(packages::installed_packages())
			.map_err(|e| e.to_string())?;
		return Ok(serde_json::json!({ "packages": packages }));
	}

	let source = string_field(request, "sourceLanguage")?;
	let target = string_field(request, "targetLanguage")?;
	let config: TranslationConfig = request
		.get("translationConfig")
		.map(|v| serde_json::from_value(v.clone()))
		.transpose()
		.map_err(|e| e.to_string())?
		.unwrap_or_default();
	let is_local = config.provider == "local";

	if action == "warm" {
		if is_local {
			models.warm(&source, &target)?;
		} else {
			cloud::validate_config(&config)?;
			// Probe: endpoint reachable + credentials/model/pair accepted, before
			// the user selects an area. Result discarded (matches Python worker).
			cloud::cloud_translate("a", &source, &target, &config, 10)?;
		}
		return Ok(serde_json::json!({ "ok": true }));
	}

	// translate
	let blocks = request
		.get("blocks")
		.and_then(|v| v.as_array())
		.cloned()
		.unwrap_or_default();
	let mut kept: Vec<(String, String)> = Vec::new(); // (block_id, cleaned text)
	for block in &blocks {
		let text = clean_text(block.get("text").and_then(|v| v.as_str()).unwrap_or_default());
		// Punctuation/separators make Argos emit repeated glyph rows.
		if !text.chars().any(|c| c.is_alphanumeric()) {
			continue;
		}
		let id = block
			.get("id")
			.and_then(|v| v.as_str())
			.unwrap_or_default()
			.to_owned();
		kept.push((id, text));
	}

	let translated: Vec<String> = if is_local {
		let texts: Vec<String> = kept.iter().map(|(_, t)| t.clone()).collect();
		models.translate_texts(&texts, &source, &target)?
	} else {
		let mut out = Vec::with_capacity(kept.len());
		for (_, text) in &kept {
			out.push(cloud::cloud_translate(text, &source, &target, &config, 30)?);
		}
		out
	};

	let translations: Vec<Value> = kept
		.into_iter()
		.zip(translated)
		.map(|((block_id, original), translated)| {
			let mut translated = clean_text(&translated);
			// Catch empty/hallucinated output; show the source instead of noise.
			if translated.is_empty()
				|| translated.chars().count() > (original.chars().count() * 4 + 120).max(240)
			{
				translated = original.clone();
			}
			serde_json::json!({
				"blockId": block_id,
				"original": original,
				"translated": translated,
				"sourceLanguage": source,
				"targetLanguage": target,
			})
		})
		.collect();
	Ok(serde_json::json!({ "translations": translations }))
}

fn string_field(request: &Value, key: &str) -> Result<String, String> {
	request
		.get(key)
		.and_then(|v| v.as_str())
		.map(str::to_owned)
		.ok_or_else(|| format!("Missing {key} in worker request"))
}
