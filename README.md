# Captr

Windows-first, offline-first desktop translator. A floating toolbar lets you drag over any region of the primary monitor; recognized text is translated offline and shown in place on a transparent, click-through desktop overlay.

> Prototype: primary monitor only. Global shortcut, continuous monitoring, and packaged builds are subsequent milestones (see `docs/PACKAGING_PLAN.md`).

## Stack

- Tauri 2 + React + TypeScript + Vite
- Rust + XCap for monitor capture
- Native Rust workers over JSON stdin/stdout (OCR via ppocr-rs/ONNX; translation via ct2rs/CTranslate2)
- Argos Translate packages for offline translation (Python workers in `workers/` are reference-only)

## Prerequisites (Windows)

1. Install Node.js 20+ and pnpm (or npm).
2. Install Rust stable 1.85+ using [rustup](https://rustup.rs/) (the selected XCap release uses the Rust 2024 edition).
3. Install Microsoft C++ Build Tools (Desktop development with C++).
4. Ensure `cmake` is on PATH (the C++ Build Tools workload bundles one; ct2rs-sys compiles CTranslate2/SentencePiece via CMake at build time).
5. Install [uv](https://docs.astral.sh/uv/getting-started/installation/). It provisions the Python 3.10 required by the pinned PaddlePaddle CPU wheel.
6. Install Tauri prerequisites: https://v2.tauri.app/start/prerequisites/

## Run

```powershell
# From repository root
corepack enable
pnpm install

# Python worker environment (creates .venv from pyproject.toml and uv.lock)
uv sync --frozen

# Start desktop app
pnpm tauri dev
```

The translation worker is native Rust (`captr.exe --translation-worker`); no Python is needed to run the app. `uv sync --frozen` above is only required to run the reference Python workers in `workers/` directly.

## Install an Argos language package

The translation worker does not download packages automatically. Install them explicitly while online, from the app's Translation options panel (the Rust worker downloads + extracts the `.argosmodel` itself), or from the command line in dev:

```powershell
uv run python scripts\install_argos_package.py ja en
```

Replace `ja en` with the source and target language codes. Check available packages with:

```powershell
uv run python -c "import argostranslate.package as p; print([(x.from_code, x.to_code) for x in p.get_available_packages()])"
```

After installation, the translation worker works offline for installed language pairs. Argos may support a route through an intermediate language when a direct package is not installed.

## Translation settings

Open the gear button in the toolbar to configure translation:

- **Local models**: install the selected source → target Argos package on demand, and see installed pairs. Requires internet only while installing.
- **OpenAI-compatible**: set endpoint, model, and API key; requests go to the configured cloud endpoint.
- **LibreTranslate**: set endpoint and optional API key; requests go to the configured server.

Settings are saved to the Tauri app config directory. API keys are stored per provider in the OS keychain (Windows Credential Manager on Windows), never in the settings file. Clearing a key field removes that provider's key. Local packages remain the default.

## Current workflow

1. Set source and target languages, then pick **Live** or **One-shot** in the floating toolbar.
2. Click **Select area**; the captured frame is used only to pick a region, and the toolbar hides.
3. Drag over the text. **Live** keeps the overlay transparent and refreshes translations in place; **One-shot** translates once over the frozen region. Press **Esc** to cancel picking.
4. The rest of the overlay is click-through. Use **Stop live** / **Clear** to remove the overlay. Close hides the toolbar to the tray; quit from the tray.

The app captures the primary monitor only. Coordinates are monitor-local physical pixels and map to the overlay window at the monitor's DPI.

## Worker protocol

Each worker runs as one persistent process and accepts newline-delimited JSON requests (`warm`, `ocr`, `translate`), printing one JSON response line per request. The selected language pair is warmed before capture is enabled; diagnostic output belongs on stderr.

## Known limitations in Sprint 1

- System tray is implemented (Open / Quit). The capture shortcut (default `Ctrl+Shift+T`) is global and rebindable in the options panel.
- Primary monitor only; no monitor picker or multi-monitor union coordinate space.
- OCR source language is selected manually. The UI exposes the initial PaddleOCR language families; several Latin-script languages share PaddleOCR's Latin recognition model.
- PaddleOCR models are downloaded on first OCR initialization unless already cached. Pre-download/cache models before using the app offline.
- Argos requires the relevant language packages to be installed before offline translation.
- A uv-managed Python environment is expected during development. Production builds should bundle each worker as a Tauri sidecar (PyInstaller) and ship model packages separately.

## Implementation plan and status

See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) for the full milestone plan, architecture decisions, acceptance criteria, native OCR evaluation gate, and immediate next tasks. See [`docs/DEVELOPMENT_STATUS.md`](docs/DEVELOPMENT_STATUS.md) for an explicit list of what is implemented versus still pending.

The next engineering step is to validate this baseline locally, then introduce an OCR provider boundary while keeping the current Python worker as the known-good reference. Native Rust OCR is a planned migration, not included in this Sprint 1 source yet.

## Licensing note

Captr is licensed under the Apache License 2.0 (see `LICENSE`). Third-party
components and their licenses are inventoried in
`src-tauri/resources/licenses/THIRD-PARTY-NOTICES.md`, shipped with the app.

## Code signing policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

Captr releases are built by the GitHub Actions workflow in this repository
(`.github/workflows/release.yml`) from source at the tagged commit. Each
release signing request is manually approved before signing.

Team roles (solo maintainer):
- Author: [zoasr](https://github.com/zoasr)
- Reviewer: [zoasr](https://github.com/zoasr)
- Approver: [zoasr](https://github.com/zoasr)

Privacy: this program will not transfer any information to other networked
systems unless specifically requested by the user. Network activity is limited
to: downloading Argos language packages when the user installs one from
Translation options; contacting the updater endpoint to check for releases;
and — only when the user selects a cloud translation provider in settings —
sending the recognized screen text to that provider (OpenAI, LibreTranslate,
MyMemory, Google Translate / Google Cloud Translation, DeepL, or Lingva)
under that provider's own privacy policy. Everything else (capture, OCR,
offline Argos translation) runs locally with no network transfer.
