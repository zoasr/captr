//! PP-OCR `inference.yml` `character_dict` extraction.

use std::{fs, path::Path};

/// Parse `character_dict:` YAML list into `Vec<String>`. ponytail.
///
/// After `character_dict:`, accept `- ` items; strip optional `'…'` + `''`→`'`;
/// skip blank + `#` comments; stop at first non-list non-empty non-comment line.
/// Trim ASCII only (`' ','\t','\r'`, `trim_start`) — U+3000 is a real dictionary character.
pub fn dictionary_from_yml(yaml: &str) -> Vec<String> {
	let mut in_dictionary = false;
	let mut characters = Vec::new();
	for line in yaml.lines() {
		// ponytail: trim ASCII only — U+3000 is a real dictionary character.
		let trimmed = line.trim_start().trim_end_matches([' ', '\t', '\r']);
		if !in_dictionary {
			in_dictionary = trimmed.starts_with("character_dict:");
			continue;
		}
		if let Some(raw) = trimmed.strip_prefix("- ") {
			let character = raw
				.strip_prefix('\'')
				.and_then(|value| value.strip_suffix('\''))
				.map(|value| value.replace("''", "'"))
				.unwrap_or_else(|| raw.to_owned());
			characters.push(character);
		} else if trimmed.is_empty() || trimmed.starts_with('#') {
			continue;
		} else {
			break;
		}
	}
	characters
}

/// Write `dict.txt` from `inference.yml` if `dict.txt` missing/empty.
///
/// `fs::read_to_string`, `dictionary_from_yml`, non-empty, `fs::write(join("\n"))`.
/// `"No character dictionary found in …"`.
pub fn ensure_dictionary(yaml_path: &Path, dictionary_path: &Path) -> Result<(), String> {
	if fs::metadata(dictionary_path)
		.map(|meta| meta.len() > 0)
		.unwrap_or(false)
	{
		return Ok(());
	}
	let yaml = fs::read_to_string(yaml_path).map_err(|e| e.to_string())?;
	let characters = dictionary_from_yml(&yaml);
	if characters.is_empty() {
		return Err(format!(
			"No character dictionary found in {}",
			yaml_path.display()
		));
	}
	fs::write(dictionary_path, characters.join("\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn dictionary_parser_unwraps_quoted_yaml_values() {
		let yaml =
            "PostProcess:\n  character_dict:\n  - '!' \n  - ''''\n  - ا\n  - \u{3000}\n  name: done\n";
		assert_eq!(dictionary_from_yml(yaml), vec!["!", "'", "ا", "\u{3000}"]);
	}
}
