# AGENTS.md

## Shape

- Windows-first Tauri 2 prototype. Frontend lives at repo root (`src/`, `index.html`); Tauri commands live in `src-tauri/src/lib.rs`, and `main.rs` only calls `run()`.
- `pnpm-workspace.yaml` lists `apps/*`, but there is no `apps/` package — the root `package.json` is the app.
- `workers/` are child processes spawned by Rust, not an importable package (`pyproject.toml` sets `package = false`). Rust resolves them as `CARGO_MANIFEST_DIR/../workers`; preserve that path relationship if moving the crate.
- UI calls `prepare`, `run_ocr`, `run_translation`, `install_translation_package`, `list_translation_packages`, `load_settings`, and `save_settings` from `src/App.tsx`; `capture_primary_monitor` is internal. JSON keys are camelCase across TS types (`src/types.ts`), Rust serde structs, and both Python workers — change all layers together.

## Commands

- Setup: `corepack enable`, `pnpm install`, `uv sync --frozen`. Python is pinned to 3.10 (`uv.lock`/`.python-version`); Rust 1.85+ and MSVC Build Tools are required for XCap 0.9.10.
- Use the uv lock, not `workers/requirements.txt`, for the dev environment.
- Use `pnpm tauri dev` for end-to-end work. `pnpm dev` is Vite-only, so Tauri `invoke` calls will fail. `tauri.conf.json` runs `pnpm dev` automatically before dev.
- If plain `python` is not the uv env: `$env:SCREEN_TRANSLATOR_PYTHON = (Resolve-Path .venv\Scripts\python.exe).Path` before `pnpm tauri dev`.
- `pnpm build` = `tsc && vite build`, also used as Tauri's `beforeBuildCommand`. No test/lint/format scripts exist; don't invent `pnpm test`.
- Vite uses strict port 1420; HMR switches to port 1421 only when `TAURI_DEV_HOST` is set.

## Workers and offline data

- Workers are persistent processes using newline-delimited JSON on stdin/stdout; stdout is machine-only. Requests use `action: "warm" | "ocr" | "translate" | "listPackages"`; translation requests carry `translationConfig` (`local` | `openai` | `libretranslate`). Failures return `{"error": "..."}` on the same line without exiting. Logs belong on stderr.
- Argos packages are never auto-downloaded. Install while online with `uv run python scripts/install_argos_package.py <source> <target>`; translation fails if a language code is not installed. PaddleOCR models download on first OCR unless already cached.
- Language codes are app-specific: `LANGUAGES` in `src/App.tsx` maps through `OCR_LANGS` in `workers/ocr_worker.py` (several codes deliberately share PaddleOCR's Latin model). Add new codes in both places.
- Selection rectangles are physical pixels of the primary-monitor screenshot; OCR blocks carry crop-local polygons. Keep App overlay math and worker crop logic in sync.

## Scope and generated files

- Floating toolbar + transparent click-through overlay over the primary monitor are implemented. No global shortcut, continuous capture, multi-monitor support, or packaged Python sidecars yet.
- Window close hides to tray; tray **Quit** is the exit path.
- Settings persist in `app_config_dir/settings.json`; translation API keys live in the OS keychain via the `keyring` crate, keyed by provider. Never write keys to the settings file.
- `docs/IMPLEMENTATION_PLAN.md` owns the OCR-provider boundary and native-OCR benchmark exit gate; Python OCR is the known-good baseline until that gate passes.
- Don't edit generated `src-tauri/gen/`, `src-tauri/target/`, `dist/`, or `.venv/`.
