import type { Dock } from "./lib/geometry";

export type CaptureResult = {
  imageBase64: string;
  width: number;
  height: number;
  monitorX: number;
  monitorY: number;
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TranslationProvider =
  | "local"
  | "openai"
  | "libretranslate"
  | "mymemory"
  | "google-gtx"
  | "google-cloud"
  | "deepl"
  | "lingva";

export type TranslationConfig = {
  provider: TranslationProvider;
  endpoint: string;
  apiKey: string;
  model: string;
};

export type InstalledPackage = {
  sourceLanguage: string;
  targetLanguage: string;
};

/** `install-progress` event payload while an Argos package downloads/installs.
 *  `percent`/`totalBytes` are null when the server sends no Content-Length. */
export type InstallProgress = {
  stage: "index" | "downloading" | "extracting";
  sourceLanguage: string;
  targetLanguage: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
};

/** OCR engine: Windows OCR if its pack is installed (`auto`), Windows OCR
 *  only (errors if the pack is missing), or built-in ppocr. */
export type OcrEnginePref = "auto" | "windows" | "builtin";

export type ThemePref = "system" | "dark" | "light";

/** Update release channel (`off` disables checks entirely). */
export type UpdateChannel = "alpha" | "beta" | "stable" | "off";

/** A checked update (`update-available` event / `check_for_update` result). */
export type UpdateInfo = {
  version: string;
  notes: string;
  channel: string;
};

/** `update-progress` event payload while an update downloads.
 *  `percent`/`totalBytes` are null when the server sends no Content-Length. */
export type UpdateProgress = {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
};

export type AppSettings = {
  sourceLanguage: string;
  targetLanguage: string;
  liveMode: boolean;
  dock: Dock;
  translationConfig: TranslationConfig;
  /** Global capture shortcut accelerator (global-hotkey format); "" = disabled. */
  shortcut: string;
  ocrEngine: OcrEnginePref;
  /** Per-source-language OCR engine overrides; absent languages use `ocrEngine`. */
  ocrEngineByLanguage: Partial<Record<string, OcrEnginePref>>;
  /** UI color theme (`system`, `dark`, or `light`). */
  theme: ThemePref;
  /** Overlay translation card opacity (0.5 – 1.0). */
  overlayOpacity: number;
  /** Overlay translation text scale multiplier (0.85 – 1.4). */
  overlayFontScale: number;
  /** Whether to draw a subtle scrim behind the live translation region. */
  overlayBackdrop: boolean;
  /** Update release channel. */
  updateChannel: UpdateChannel;
};

export type OverlaySession = {
  capture: CaptureResult;
  sourceLanguage: string;
  targetLanguage: string;
  translationConfig: TranslationConfig;
  rect: Rect | null;
  live: boolean;
};

export type OcrBlock = {
  id: string;
  text: string;
  confidence: number;
  polygon: [number, number][];
};

export type OcrResult = {
  imageWidth: number;
  imageHeight: number;
  blocks: OcrBlock[];
};

export type Translation = {
  blockId: string;
  original: string;
  translated: string;
  sourceLanguage: string;
  targetLanguage: string;
};

export type TranslationResult = {
  translations: Translation[];
};

export type LiveUpdate = {
  recognized: OcrResult;
  translated: TranslationResult;
  latencyMs: number;
  imageBase64: string;
};

export type WorkerState = {
  status: "starting" | "warming" | "busy" | "ready" | "cold" | "error";
  detail: string;
};

export type WorkerStatus = {
  ocr: WorkerState;
  translation: WorkerState;
};
