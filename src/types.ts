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

export type AppSettings = {
  sourceLanguage: string;
  targetLanguage: string;
  liveMode: boolean;
  dock: Dock;
  translationConfig: TranslationConfig;
  /** Global capture shortcut accelerator (global-hotkey format); "" = disabled. */
  shortcut: string;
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
