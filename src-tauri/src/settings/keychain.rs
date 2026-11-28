//! OS keychain access for translation API keys.
//!
//! Keys are never written to `settings.json`, logs, or commits. Service is
//! `com.screentranslator.desktop`; key is `translation-api-key:{provider}`.

use keyring::Entry;

/// Keychain service name.
pub const KEYRING_SERVICE: &str = "com.screentranslator.desktop";

/// Open the keychain entry for `provider`.
///
/// Key name is `translation-api-key:{provider}`. Errors are stringified; no key
/// material is included in error strings.
pub fn api_key_entry(provider: &str) -> Result<Entry, String> {
	Entry::new(KEYRING_SERVICE, &format!("translation-api-key:{provider}"))
		.map_err(|e| format!("Could not open system keychain: {e}"))
}

/// Load an API key for `provider`.
///
/// Missing entries, keychain errors, and unavailable secrets return `""`;
/// saving still reports keychain errors. Never logs the key.
pub fn load_api_key(provider: &str) -> String {
	api_key_entry(provider)
		.and_then(|entry| entry.get_password().map_err(|e| e.to_string()))
		.unwrap_or_default()
}

/// Save an API key for `provider`.
///
/// Empty `key` deletes the credential (`delete_credential`, errors ignored);
/// otherwise `set_password`. Errors are `"Could not save API key to system keychain: …"`.
/// Never persists to `settings.json`.
pub fn save_api_key(provider: &str, key: &str) -> Result<(), String> {
	let entry = api_key_entry(provider)?;
	if key.is_empty() {
		let _ = entry.delete_credential();
		Ok(())
	} else {
		entry
			.set_password(key)
			.map_err(|e| format!("Could not save API key to system keychain: {e}"))
	}
}
