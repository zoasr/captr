<div align="center">

<p align="center"><img src="src-tauri/icons/icon.png" alt="Captr icon" width="112" height="112"></p>

# Captr

**Drag over any text. Get the translation, right where it was.**

Windows-first, offline-first screen translator: a floating toolbar captures a
region of your primary monitor, OCR reads it natively, and translations render
in place on a transparent, click-through overlay.

[![Version](https://img.shields.io/badge/version-0.1.0-blue)](#)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6)](#)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-FFC131)](#)
[![React](https://img.shields.io/badge/React-19-61DAFB)](#)
[![Rust](https://img.shields.io/badge/Rust-1.85%2B-DEA584)](#)

![Offline-first](https://img.shields.io/badge/offline--first-local%20OCR%20%2B%20Argos-lightgrey)
![Primary monitor](https://img.shields.io/badge/capture-primary%20monitor-lightgrey)

</div>

---

## Features

- **Region capture**: drag over any area of the primary monitor
- **Live or One-shot**: live mode refreshes translations in place; one-shot translates once over a frozen region
- **Offline by default**: native OCR (ppocr-rs / ONNX) + local Argos translation via CTranslate2; no network needed
- **Optional cloud providers**: OpenAI-compatible, LibreTranslate, MyMemory, Google, DeepL, Lingva
- **Keys stay private**: API keys live in the OS keychain, never in the settings file
- **Global shortcut**: `Ctrl+Shift+T` by default, rebindable in options
- **Tray resident**: close hides to tray; quit from the tray

## Install

Grab the latest Windows installer from
[Releases](https://github.com/zoasr/captr/releases): or build from source below.

> WebView2 is required on Windows; the installer bundles its bootstrapper.

## Prerequisites (Windows)

| Tool                                                                                                                                  | Why                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Node.js 20+](https://nodejs.org/) + pnpm                                                                                             | Frontend + Tauri CLI                                                                                                   |
| [Rust 1.85+](https://rustup.rs/)                                                                                                      | XCap 0.9 uses the 2024 edition                                                                                         |
| [MSVC Build Tools](https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022) (_Desktop development with C++_) | Native compilation: see the [rustup Windows guide](https://rust-lang.github.io/rustup/installation/windows-msvc.html) |
| `cmake` on PATH                                                                                                                       | ct2rs-sys builds CTranslate2 at compile time                                                                           |
| Python 3 (any recent)                                                                                                                   | Build-time only: stdlib fetch scripts in `scripts/` (release builds)                                                   |
| [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)                                                                      | WebView2 & platform deps                                                                                               |

First build needs internet (Rust crates, ONNX Runtime binaries); OCR model
weights download on first run unless already cached: pre-cache them before
going offline.

## Development

```powershell
git clone https://github.com/zoasr/captr.git
cd captr

corepack enable
pnpm install

# Stage gitignored bundle resources (OCR models + ONNX Runtime DLLs).
# Required once after cloning: tauri.conf.json bundle.resources paths are
# validated at compile time, so `tauri dev` fails without them
# ("resource path `resources/models` doesn't exist"). Needs network + Python 3.
./scripts/stage-resources.ps1

# Desktop app (Vite + Tauri)
pnpm tauri dev
```

- `pnpm dev`: Vite-only frontend (Tauri commands will fail; use `pnpm tauri dev` for the real app)
- `pnpm build`: type-check + production frontend build
- `pnpm tauri build`: NSIS installer

The app itself is native Rust end-to-end: OCR and translation workers re-exec
the same binary (`--ocr-worker`, `--translation-worker`) over JSON on
stdin/stdout. No Python is needed to run it.

## Language packages (offline translation)

Argos packages are never auto-downloaded. Install one while online from the
toolbar's Translation options.

Once installed, translation runs fully offline for that pair (Argos can also
route through an intermediate language when no direct package exists).

## Usage

1. Pick source/target languages and **Live** or **One-shot** in the floating toolbar.
2. **Select area** (or `Ctrl+Shift+T`), then drag over the text. `Esc` cancels.
3. **Stop live** / **Clear** removes the overlay; closing the toolbar hides it to the tray.

Translation providers (gear button in the toolbar): **Local models** (default),
OpenAI-compatible, LibreTranslate, MyMemory, Google Translate / Google Cloud
Translation, DeepL, Lingva. Settings are saved to the Tauri app config dir;
keys go to the Windows Credential Manager per provider.

## Limitations

- Primary monitor only: no multi-monitor picker yet
- OCR source language is chosen manually (several Latin-script languages share one recognition model)
- Argos pairs must be installed before offline use

## Docs

- [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md): plan & architecture
- [`docs/DEVELOPMENT_STATUS.md`](docs/DEVELOPMENT_STATUS.md): what's done vs. pending
- [`docs/PACKAGING_PLAN.md`](docs/PACKAGING_PLAN.md): packaging & signing

## License & privacy

Captr is licensed under the [Apache License 2.0](LICENSE); third-party notices
are in `src-tauri/resources/licenses/THIRD-PARTY-NOTICES.md`.

**Privacy:** Captr can use online translation services. If you select a cloud
provider (OpenAI, LibreTranslate, MyMemory, Google Translate or Google Cloud
Translation, DeepL, or Lingva), the recognized text from your screen selection
is sent over the network to that provider and processed under that provider's
privacy policy. With the default local provider, capture, OCR, and Argos
translation run entirely on your machine and nothing leaves it. Other network
use is limited to downloading Argos packages you install and checking the
updater for releases.

**Code signing:** free code signing provided by SignPath.io, certificate by
SignPath Foundation. Releases are built by `.github/workflows/release.yml`
from the tagged commit; each signing request is manually approved
(maintainer: [zoasr](https://github.com/zoasr)).
