# Captr — Implementation Plan

## Product goal

A Windows-first, cross-platform desktop utility that lets a user select a screen region, recognizes text locally, translates it offline, and displays translated text in a readable overlay aligned with the original content.

## Architecture decisions

| Area | Decision | Rationale |
|---|---|---|
| Desktop shell | Tauri 2 | Small native shell with Rust integration and web UI |
| UI | React + TypeScript + Vite | Fast iteration for selection, settings, and overlay controls |
| Native core | Rust | Capture, window lifecycle, coordinates, and OCR subprocess orchestration |
| Screen capture | XCap initially | Existing primary-monitor capture vertical slice |
| OCR (current) | `ppocr-rs` worker backed by ONNX Runtime | Native OCR migration; keeps the crash-isolation subprocess boundary |
| OCR (historical) | PaddleOCR Python worker | Accuracy baseline; no longer in the OCR path |
| Translation | Argos Translate Python worker | Keep translation migration separate; offline package-based translation |
| IPC | JSON over stdin/stdout for workers | Simple process boundary; stdout reserved for machine-readable response |
| Initial target | Windows | Validate one packaging/runtime path before expanding |

Do not couple the React UI to a specific OCR engine. The UI should consume normalized OCR blocks and polygons, regardless of whether recognition is performed by Python or Rust.

## Milestones and exit criteria

### M0 — Local baseline (repository state)
- [x] Tauri 2 + React + TypeScript project scaffold
- [x] Capture the primary monitor
- [x] Select a rectangle in the screenshot preview
- [x] OCR the selected rectangle through a Python worker
- [x] Translate recognized blocks through Argos Translate
- [x] Preview translated blocks over the screenshot
- [x] System tray Open/Quit menu and close-to-hide behavior
- [ ] Run and validate a full Windows desktop build on the developer machine

### M1 — Stabilize the development baseline
- [ ] Install dependencies using the README instructions
- [ ] Run `pnpm build`
- [ ] Run `pnpm tauri dev` on Windows
- [ ] Verify capture dimensions, crop coordinates, and OCR polygon alignment at 100%, 125%, and 150% display scaling
- [ ] Add a small set of repeatable OCR fixture images and record baseline output
- [ ] Fix any build/runtime issues before introducing a second OCR engine

### M2 — OCR provider boundary
- [ ] Move OCR request/response types into a dedicated Rust module
- [ ] Define an `OcrProvider` interface with a normalized result contract
- [ ] Implement the existing Python worker as the first provider
- [ ] Keep the Tauri command and frontend independent of provider selection
- [ ] Add provider selection through configuration, not UI-specific conditionals

Suggested normalized contract:

```rust
pub struct OcrOptions {
    pub language: String,
    pub detect_orientation: bool,
    pub minimum_confidence: f32,
}

pub struct OcrBlock {
    pub id: String,
    pub text: String,
    pub confidence: f32,
    pub polygon: Vec<[f32; 2]>,
}

pub struct OcrResult {
    pub image_width: u32,
    pub image_height: u32,
    pub blocks: Vec<OcrBlock>,
}

pub trait OcrProvider: Send + Sync {
    fn recognize(
        &self,
        image: &image::DynamicImage,
        options: &OcrOptions,
    ) -> Result<OcrResult, OcrError>;
}
```

The code above is the intended interface, not a claim that a native provider is already implemented.

### M3 — Evaluate native OCR

Benchmark at least:
- `ppocr-rs` (PP-OCR ONNX / ONNX Runtime)
- `pure-onnx-ocr` (PP-OCR ONNX pipeline)

Do not choose based on crate popularity or language alone. Verify the exact current crate release, model provenance, ONNX Runtime requirements, target triples, model licenses, and language model availability before pinning dependencies.

Test set must include English/Latin, Arabic, Chinese, Japanese, Korean, and Cyrillic. Add Devanagari if it is a supported product requirement. Use the same screenshots and crops for both engines.

Record:
- Character error rate (CER) and word error rate (WER)
- Detection recall and polygon/box alignment
- Cold-start time and warm inference latency
- Peak memory and packaged application size
- Offline first-run behavior
- Language/model coverage and license constraints

**Native OCR exit gate:** do not replace the current Python provider until the native candidate meets the required language coverage and has no unacceptable accuracy or latency regression on the fixture set.

### M4 — Integrate native OCR
- [x] Implement the selected engine in the OCR worker (`src-tauri/src/ocr.rs`)
- [x] Load the inference session once and reuse it; do not reload model files for every request
- [x] Keep inference off the UI thread
- [ ] Run Python and native providers side by side during evaluation
- [x] Make native OCR the default after user-approved accuracy/coverage tradeoffs
- [x] Remove PaddleOCR/PaddlePaddle from the application runtime after native migration
- [x] Retain Python only for Argos translation

### M5 — Real desktop overlay
- [x] Add a dedicated transparent, always-on-top overlay window
- [ ] Implement click-through mode and an explicit interaction toggle
- [ ] Map monitor-local physical-pixel polygons to desktop coordinates correctly
- [x] Add a global shortcut to capture/select a region (default `Ctrl+Shift+T`, rebindable in the options panel; Rust registers via `tauri-plugin-global-shortcut` and emits `capture-shortcut` to the toolbar)
- [ ] Add monitor selection and multi-monitor coordinate handling
- [ ] Preserve text readability with configurable background, padding, and font scaling

The toolbar and overlay windows are live. The overlay is click-through after a translation; an explicit interaction toggle and multi-monitor handling are still open.

### M6 — Offline model and package management
- [ ] Store model metadata (engine, model version, supported languages, format, checksum, license)
- [ ] Verify model checksums before loading
- [ ] Provide explicit install/remove/status UX for OCR models and Argos packages
- [ ] Make first-run model setup understandable and prevent surprise downloads
- [ ] Bundle or install ONNX Runtime in a deterministic way for each platform
- [ ] Package Python Argos worker as a sidecar for production, or replace it in a later separately scoped project

### M7 — Continuous translation and performance
- [ ] Add opt-in periodic capture of a selected region
- [ ] Use latest-frame-wins scheduling; discard stale queued frames
- [ ] Cache translation by source text + source language + target language
- [ ] Debounce repeated OCR results and avoid flickering overlays
- [ ] Add pause/resume and CPU usage controls

### M8 — Release readiness
- [ ] Clean Windows installation test on a machine without Python or Rust installed
- [ ] Signed Windows installer and update strategy
- [ ] Validate macOS permissions, capture, runtime loading, and packaging
- [ ] Validate Linux desktop/Wayland/X11 behavior and packaging
- [ ] Audit licenses for application dependencies, OCR models, translation packages, and bundled runtimes

## Immediate next work session

1. Clone/extract this repository and follow the README setup.
2. Confirm `pnpm build` succeeds.
3. Run `pnpm tauri dev` and test the capture → select → OCR → translate flow.
4. Fix baseline build/runtime issues and record them before starting the Rust OCR migration.
5. Implement M2's provider boundary while retaining Python as the working provider.
6. Build a small multilingual fixture set and benchmark native candidates before selecting one.

## Non-goals for the first implementation

- Cloud OCR or cloud translation
- User accounts or synchronization
- Automatic continuous screen scanning by default
- Replacing Argos Translate at the same time as OCR
- Claiming cross-platform readiness before each OS has been tested

## Risks to manage

- OCR language support is model-specific; a single model family may not cover every script.
- ONNX Runtime native libraries and model files must be packaged correctly for each OS/architecture.
- Screen coordinates, DPI scaling, and multi-monitor origins can cause overlay misalignment.
- PaddleOCR and Argos dependencies/models have separate licensing and packaging considerations.
- Offline-first behavior requires explicit model/package installation and verification, not merely local inference code.
