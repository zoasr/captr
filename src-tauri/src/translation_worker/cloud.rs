//! Cloud translation providers, ported from the former Python translation worker
//! (`cloud_translate` / `validate_cloud_config`). `local` is handled by
//! `super::local`; everything else is an HTTP call via ureq. Error strings keep
//! the Python worker's shapes (`HTTP {code}: …`, reachability) for UI parity.

use crate::types::TranslationConfig;
use serde_json::Value;
use std::time::Duration;

const OPENAI_DEFAULT: &str = "https://api.openai.com/v1";
const LIBRETRANSLATE_DEFAULT: &str = "https://libretranslate.com";
const MYMEMORY_DEFAULT: &str = "https://api.mymemory.translated.net";
const GOOGLE_GTX_DEFAULT: &str = "https://translate.googleapis.com";
const GOOGLE_CLOUD_DEFAULT: &str = "https://translation.googleapis.com";
const DEEPL_DEFAULT: &str = "https://api-free.deepl.com";
const LINGVA_DEFAULT: &str = "https://lingva.dialectapp.org";
const USER_AGENT: &str = "Captr-Translation/1.0";

fn cloud_code(code: &str) -> &str {
	match code {
		"zh-cht" => "zh-TW",
		other => other,
	}
}

fn google_code(code: &str) -> &str {
	match code {
		"zh" => "zh-CN",
		"zh-cht" => "zh-TW",
		other => other,
	}
}

fn deepl_code(code: &str, target: bool) -> String {
	// ponytail: fixed variants (EN-GB/PT-PT/ZH-HANS) — app lang list is unregionalised.
	match (code, target) {
		("en", true) => "EN-GB".into(),
		("pt", true) => "PT-PT".into(),
		("zh", true) => "ZH-HANS".into(),
		("zh-cht", true) => "ZH-HANT".into(),
		("zh", false) | ("zh-cht", false) => "ZH".into(),
		(other, _) => other.to_uppercase(),
	}
}

/// Mirror of Python `validate_cloud_config` (also probe-runs on `warm`).
pub fn validate_config(config: &TranslationConfig) -> Result<(), String> {
	match config.provider.as_str() {
		"openai" => {
			if config.api_key.is_empty() {
				return Err("OpenAI API key is missing in translation options".into());
			}
			if config.model.is_empty() {
				return Err("OpenAI model is missing in translation options".into());
			}
		}
		"google-cloud" => {
			if config.api_key.is_empty() {
				return Err("Google Cloud API key is missing in translation options".into());
			}
		}
		"deepl" => {
			if config.api_key.is_empty() {
				return Err("DeepL API key is missing in translation options".into());
			}
		}
		"local" | "libretranslate" | "mymemory" | "google-gtx" | "lingva" => {}
		other => return Err(format!("Unknown translation provider: {other}")),
	}
	Ok(())
}

fn endpoint(config: &TranslationConfig, default: &str) -> String {
	let trimmed = config.endpoint.trim().trim_end_matches('/');
	if trimmed.is_empty() {
		default.to_owned()
	} else {
		trimmed.to_owned()
	}
}

fn map_error(err: ureq::Error) -> String {
	match err {
		ureq::Error::Status(code, response) => {
			let detail: String = response
				.into_string()
				.unwrap_or_default()
				.chars()
				.take(300)
				.collect();
			format!("HTTP {code}: {detail}")
		}
		ureq::Error::Transport(t) => format!("Could not reach translation endpoint: {t}"),
	}
}

fn read_json(response: Result<ureq::Response, ureq::Error>) -> Result<Value, String> {
	let response = response.map_err(map_error)?;
	response
		.into_json::<Value>()
		.map_err(|e| format!("Could not parse translation endpoint response: {e}"))
}

fn agent(timeout_secs: u64) -> ureq::Agent {
	ureq::AgentBuilder::new()
		.timeout(Duration::from_secs(timeout_secs))
		.user_agent(USER_AGENT)
		.build()
}

fn get_json(
	agent: &ureq::Agent,
	url: &str,
	query: &[(&str, &str)],
) -> Result<Value, String> {
	let mut req = agent.get(url);
	for (k, v) in query {
		req = req.query(k, v);
	}
	read_json(req.call())
}

fn post_json(agent: &ureq::Agent, url: &str, body: &Value) -> Result<Value, String> {
	let text = serde_json::to_string(body).map_err(|e| e.to_string())?;
	read_json(
		agent
			.post(url)
			.set("Content-Type", "application/json")
			.send_string(&text),
	)
}

fn post_form(
	agent: &ureq::Agent,
	url: &str,
	pairs: &[(&str, &str)],
) -> Result<Value, String> {
	read_json(agent.post(url).send_form(pairs))
}

fn field<'a>(value: &'a Value, key: &str) -> Result<&'a Value, String> {
	value
		.get(key)
		.ok_or_else(|| format!("Missing {key} in translation endpoint response"))
}

fn field_str<'a>(value: &'a Value, key: &str) -> Result<&'a str, String> {
	field(value, key)?
		.as_str()
		.ok_or_else(|| format!("Missing {key} in translation endpoint response"))
}

/// Translate one short text via the configured cloud provider (Python `cloud_translate`).
pub fn cloud_translate(
	text: &str,
	source: &str,
	target: &str,
	config: &TranslationConfig,
	timeout_secs: u64,
) -> Result<String, String> {
	let agent = agent(timeout_secs);
	match config.provider.as_str() {
		"openai" => {
			if config.api_key.is_empty() {
				return Err("OpenAI API key is missing in translation options".into());
			}
			if config.model.is_empty() {
				return Err("OpenAI model is missing in translation options".into());
			}
			let url = format!("{}/chat/completions", endpoint(config, OPENAI_DEFAULT));
			let body = serde_json::json!({
				"model": config.model,
				"temperature": 0,
				"messages": [
					{"role": "system", "content": format!(
						"Translate the user's text from {} to {}. Return only the translation.",
						cloud_code(source), cloud_code(target))},
					{"role": "user", "content": text},
				],
			});
			let text_body = serde_json::to_string(&body).map_err(|e| e.to_string())?;
			let payload = read_json(
				agent
					.post(&url)
					.set("Authorization", &format!("Bearer {}", config.api_key))
					.set("Content-Type", "application/json")
					.send_string(&text_body),
			)?;
			let content = field(&payload, "choices")?
				.as_array()
				.and_then(|a| a.first())
				.ok_or("Missing choices in translation endpoint response")?;
			Ok(field_str(field(content, "message")?, "content")?.trim().to_owned())
		}
		"libretranslate" => {
			let url = format!("{}/translate", endpoint(config, LIBRETRANSLATE_DEFAULT));
			let mut pairs = vec![
				("q", text),
				("source", cloud_code(source)),
				("target", cloud_code(target)),
			];
			if !config.api_key.is_empty() {
				pairs.push(("api_key", config.api_key.as_str()));
			}
			let payload = post_form(&agent, &url, &pairs)?;
			Ok(field_str(&payload, "translatedText")?.to_owned())
		}
		"mymemory" => {
			let url = format!("{}/get", endpoint(config, MYMEMORY_DEFAULT));
			let langpair = format!("{}|{}", google_code(source), google_code(target));
			let mut query = vec![("q", text), ("langpair", langpair.as_str())];
			if !config.api_key.is_empty() {
				// apiKey field carries the contact email in the UI for this provider
				query.push(("de", config.api_key.as_str()));
			}
			let payload = get_json(&agent, &url, &query)?;
			// Python compared str(responseStatus) == "200" (API sends numeric 200).
			let status_ok = field(&payload, "responseStatus")
				.map(|v| v.as_str() == Some("200") || v.as_i64() == Some(200))
				.unwrap_or(false);
			if !status_ok {
				return Err(
					field_str(&payload, "responseDetails").unwrap_or("MyMemory request failed").to_owned()
				);
			}
			Ok(field_str(field(&payload, "responseData")?, "translatedText")?.to_owned())
		}
		"google-gtx" => {
			// ponytail: unofficial Google endpoint, no key/SLA; may be blocked or change shape.
			let url = format!(
				"{}/translate_a/single",
				endpoint(config, GOOGLE_GTX_DEFAULT)
			);
			let payload = get_json(
				&agent,
				&url,
				&[
					("client", "gtx"),
					("sl", google_code(source)),
					("tl", google_code(target)),
					("dt", "t"),
					("q", text),
				],
			)?;
			let chunks = payload
				.as_array()
				.and_then(|a| a.first())
				.and_then(|a| a.as_array())
				.ok_or("Missing translation chunks in endpoint response")?;
			let mut out = String::new();
			for chunk in chunks {
				if let Some(part) = chunk.as_array().and_then(|a| a.first()).and_then(|v| v.as_str()) {
					out.push_str(part);
				}
			}
			Ok(out)
		}
		"google-cloud" => {
			if config.api_key.is_empty() {
				return Err("Google Cloud API key is missing in translation options".into());
			}
			let url = format!(
				"{}/language/translate/v2?key={}",
				endpoint(config, GOOGLE_CLOUD_DEFAULT),
				percent_encode(&config.api_key),
			);
			let body = serde_json::json!({
				"q": text, "source": google_code(source), "target": google_code(target), "format": "text",
			});
			let payload = post_json(&agent, &url, &body)?;
			let first = field(&payload, "translations")?
				.as_array()
				.and_then(|a| a.first())
				.ok_or("Missing translations in translation endpoint response")?;
			Ok(field_str(first, "translatedText")?.to_owned())
		}
		"deepl" => {
			if config.api_key.is_empty() {
				return Err("DeepL API key is missing in translation options".into());
			}
			let url = format!("{}/v2/translate", endpoint(config, DEEPL_DEFAULT));
			let src = deepl_code(source, false);
			let tgt = deepl_code(target, true);
			let payload = read_json(
				agent
					.post(&url)
					.set("Authorization", &format!("DeepL-Auth-Key {}", config.api_key))
					.send_form(&[
						("text", text),
						("source_lang", src.as_str()),
						("target_lang", tgt.as_str()),
					]),
			)?;
			let first = field(&payload, "translations")?
				.as_array()
				.and_then(|a| a.first())
				.ok_or("Missing translations in translation endpoint response")?;
			Ok(field_str(first, "text")?.to_owned())
		}
		"lingva" => {
			let base = endpoint(config, LINGVA_DEFAULT);
			let url = format!(
				"{}/api/v1/{}/{}/{}",
				base,
				google_code(source),
				google_code(target),
				percent_encode(text),
			);
			let payload = get_json(&agent, &url, &[])?;
			if let Some(err) = payload.get("error").and_then(|v| v.as_str()) {
				return Err(err.to_owned());
			}
			Ok(field_str(&payload, "translation")?.to_owned())
		}
		other => Err(format!("Unknown translation provider: {other}")),
	}
}

/// Minimal percent-encoding for path/query segments (unreserved kept, rest %XX).
fn percent_encode(value: &str) -> String {
	let mut out = String::with_capacity(value.len());
	for byte in value.bytes() {
		match byte {
			b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
				out.push(byte as char)
			}
			_ => out.push_str(&format!("%{byte:02X}")),
		}
	}
	out
}
