import type { ThemePref, TranslationConfig, UpdateChannel } from "./types";

/** Language codes are app-specific; OCR_LANGS in the worker maps them to models. */
export const LANGUAGES = [
  ["en", "English"],
  ["ja", "Japanese"],
  ["zh", "Chinese (Simplified)"],
  ["zh-cht", "Chinese (Traditional)"],
  ["ko", "Korean"],
  ["ar", "Arabic"],
  ["fr", "French"],
  ["de", "German"],
  ["es", "Spanish"],
  ["ru", "Russian"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["hi", "Hindi"],
  ["tr", "Turkish"],
] as const;

/** Default capture shortcut. Keep in sync with `DEFAULT_CAPTURE_SHORTCUT` in `src-tauri/src/types.rs`. */
export const DEFAULT_SHORTCUT = "ctrl+shift+KeyT";

export const DEFAULT_TRANSLATION_CONFIG: TranslationConfig = {
  provider: "local",
  endpoint: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
};

export const DEFAULT_THEME: ThemePref = "dark";
export const DEFAULT_OVERLAY_OPACITY = 0.85;
export const DEFAULT_OVERLAY_FONT_SCALE = 1;
export const DEFAULT_OVERLAY_BACKDROP = false;
/** Default update channel. Keep in sync with `default_update_channel` in `src-tauri/src/types.rs`. */
export const DEFAULT_UPDATE_CHANNEL: UpdateChannel = "alpha";
