# Changelog

All notable changes to Captr are documented here. This project follows
[Keep a Changelog](https://keepachangelog.com/) loosely. Versions are SemVer
tags `vMAJOR.MINOR.PATCH[-alpha.N|-beta.N|-rc.N]` (plain tag = stable); use
`scripts/bump-version.ps1` to bump. Repo files carry the base version and the
full tag version is injected at build time. The `0.1.0` line is frozen legacy
(its installs report plain `0.1.0`), so the next train starts at `0.2.0`.

## [0.2.0-alpha.1] - 2026-12-20

> **Alpha release.** Expect rough edges - report issues on GitHub.

### Added

- **Overlay select/copy mode:** new overlay-controls pill window with
  per-chip copy, tabs to switch between source and translation, and
  pause/resume for the live loop.
- **Channel-based updates:** alpha/beta/stable/off channels in settings
  with a prompt-to-install flow, update toast with progress, and tray item.
- **Toolbar/theme settings:** single-row command bar with sleek dock notch,
  theme and overlay appearance preferences, and shadcn Slider controls for
  opacity and text size.
- **Release tooling:** `scripts/bump-version.ps1` SemVer bump script and
  `chore(ocr)` WinOCR probe example.

### Changed

- **Overlay:** restyled HUD toast and region frame.
- **Build:** rust-lld linker and slim dev profile debug info; Cargo config
  moved to repo root.

### Fixed

- **Toolbar:** language selects no longer crush with a region active.
- **Icon:** rounded-tile corners are now transparent.

### Downloads

- `Captr_0.2.0_x64-setup.exe` — NSIS installer (Windows x64)
- `Captr_0.2.0_portable-x64.zip` — portable build (exe + DLLs + models)
- `SHA256SUMS.txt` — SHA-256 checksums

### Known limitations

- Primary monitor only; no continuous capture yet.
- Argos translation packages are not bundled — install them online from the
  toolbar before translating between a language pair.

## [0.1.0-alpha.1] - 2026-12-16

> **Alpha release.** Previous prerelease was
> [v0.1.0-beta.1](https://github.com/zoasr/captr/releases/tag/v0.1.0-beta.1);
> this build supersedes it. Expect rough edges — report issues on GitHub.

### Added

- **Windows OCR fast path:** built-in Windows.Media.Ocr engine is now the
  fast path, with a per-language engine picker and language-pack install in
  Options. PaddleOCR (ONNX) remains the fallback when no Windows OCR pack is
  installed.
- **Argos install progress:** translation package installs stream progress
  into toasts and spinners instead of blocking silently.
- **Toolbar overhaul:** window resize/dock behaviour reworked — along-edge
  dock position is preserved, snapping improved, the window fits its measured
  options height, and drag-end is polled (`left_button_down`). Includes an
  activity status bar.
- **Browser mockup testing:** `mockup-server` skill runs the real UI in Vite
  with a temporary Tauri IPC mock, no native build needed (dev only).

### Changed

- **Local translation backend:** switched to dnnl-only ct2rs (oneDNN int8
  GEMM), replacing the dnnl+mkl build, and signing plumbing prepared for
  SignPath. The unused Python workers were removed — OCR and translation are
  native Rust worker processes only.
- **Toolbar motion:** the `motion` package was replaced with CSS presence
  transitions.
- **Build:** resource staging (OCR models + ONNX/VCOMP DLLs) extracted into
  `scripts/stage-resources.ps1`.

### Fixed

- **Live capture tracking:** squashed templates no longer win patch location.
- **Overlay toasts:** long messages now wrap within the viewport.
- **LanguageSelect:** trigger padding tightened in the toolbar.

### Performance

- **Live tracking:** calibrated once per session with a limited refine
  search, instead of recalibrating continuously.
- **Dev OCR:** `ppocr-rs`/`image`/`imageproc`/`ndarray` compile optimized
  even in dev builds (~5x measured on headless OCR glue).

### Downloads

- `Captr_0.1.0_x64-setup.exe` — NSIS installer (Windows x64)
- `Captr_0.1.0_portable-x64.zip` — portable build (exe + DLLs + models)
- `SHA256SUMS.txt` — SHA-256 checksums

### Known limitations

- Primary monitor only; no continuous capture yet.
- Argos translation packages are not bundled — install them online from the
  toolbar before translating between a language pair.

## [0.1.0-beta.1] - 2026-12-07

First prerelease build: Windows NSIS installer + portable zip, offline OCR
(PaddleOCR via ONNX Runtime) and local Argos translation in native Rust
workers, floating toolbar with transparent click-through overlay over the
primary monitor, and updater artifacts (`latest.json` + signature).
