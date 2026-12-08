# AGENTS.md

## Shape

- Windows-first Tauri 2 prototype. Frontend lives at repo root (`src/`, `index.html`); Tauri commands live in `src-tauri/src/commands/*`, registered in `src-tauri/src/lib.rs`, and `main.rs` only calls `run()`. Rust modules: `app`, `window`, `types`, `state`, `capture`, `ocr`, `ocr_pipeline`, `translation`, `live`, `settings`, `workers`.
- `pnpm-workspace.yaml` lists `apps/*`, but there is no `apps/` package — the root `package.json` is the app.
- `workers/` are child processes spawned by Rust, not an importable package (`pyproject.toml` sets `package = false`). Rust resolves them as `CARGO_MANIFEST_DIR/../workers`; preserve that path relationship if moving the crate.
- UI calls `prepare`, `run_ocr`, `run_translation`, `install_translation_package`, `list_translation_packages`, `load_settings`, and `save_settings` from `src/components/toolbar/Toolbar.tsx` and `src/components/overlay/Overlay.tsx` (`src/App.tsx` only selects the window); `capture_primary_monitor` is internal. JSON keys are camelCase across TS types (`src/types.ts`), Rust serde structs, and both Python workers — change all layers together.
- Frontend layout: `src/components/{ui,toolbar,overlay}/` hold presentational components; `src/components/ui/BlockSurface.tsx` is the rigid translucent block surface (6px radius, dark fill at 82% over a backdrop blur; `--block-*` tokens in `src/styles/island.css`) mounted behind toolbar and translation cards; `src/components/toolbar/useToolbarPanel.ts` owns window shape/dock/peek state, `src/hooks/useWorkerStatus.ts` is shared, `src/lib/{geometry,overlay,motion}.ts` hold pure helpers, and `src/constants.ts` holds languages/config defaults. Styles are Tailwind v4 + `src/styles/index.css` (imports base/island/overlay CSS after Tailwind); keep the cascade order when adding files.
- Restyle stack: Tailwind v4 (`@tailwindcss/vite`), shadcn/ui CLI with **Base UI** primitives (`components.json`, generated `src/components/ui/*`), Motion (`motion/react`) and lucide-react. Both Tauri windows are transparent — never add an opaque `body` background; `<html class="dark">` enables shadcn dark tokens. Dropdowns/buttons are shadcn Base UI components (`src/components/ui/select.tsx`, `button.tsx`); `useToolbarPanel.setDropdownOpen` grows the toolbar window by `DROPDOWN_EXTRA_HEIGHT` while a Select popup is open so the portal popup is not clipped — keep that plumbing when adding dropdowns to the pill/full panels. The `@/*` alias is declared in both `tsconfig.json` and `vite.config.ts` (`resolve.alias`) — keep both in sync. Active design direction is Sileo-derived, status-reactive **card language on both surfaces** (rigid translucent block surface — `--block-*` tokens — + Sileo state tokens/grammar, no `sileo` runtime dependency; comp B and the ink thesis were superseded — see `.impeccable/`). Progress and remaining work: `docs/RESTYLE_PROGRESS.md`.

## Commands

- Setup: `corepack enable`, `pnpm install`, `uv sync --frozen`. Python is pinned to 3.10 (`uv.lock`/`.python-version`); Rust 1.85+ and MSVC Build Tools are required for XCap 0.9.10.
- Use the uv lock, not `workers/requirements.txt`, for the dev environment.
- Use `pnpm tauri dev` for end-to-end work. `pnpm dev` is Vite-only, so Tauri `invoke` calls will fail. `tauri.conf.json` runs `pnpm dev` automatically before dev.
- Browser-testing looks/behaviour without Tauri (panel states, drag/blob, docking, toasts, dropdowns): use the `mockup-server` skill at `.agents/skills/mockup-server/SKILL.md` — Vite on a spare port (not 1420) plus a temporary, `?mock=1`-gated Tauri IPC mock (`mockIPC`/`mockWindows` from `@tauri-apps/api/mocks`, per-label simulated window geometry, viewport sized to the mock window). The mock is test scaffolding only: delete it and revert `src/main.tsx` before committing; `pnpm tauri dev` remains the source of truth for native drag/window feel.
- If plain `python` is not the uv env: `$env:CAPTR_PYTHON = (Resolve-Path .venv\Scripts\python.exe).Path` before `pnpm tauri dev`.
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

## Prerequisites (build-time, all platforms)

Nothing here is provisioned by `pnpm`, `uv`, or `cargo`; install system pieces first. CI must start from a clean image.

- **Node.js 20+** and **pnpm** (`corepack enable`). Repo uses Node workspace at root; `pnpm-workspace.yaml` lists `apps/*` but root package is the app.
- **Rust stable 1.85+** via rustup. `XCap` 0.9.10 selects the Rust **2024** edition; `Cargo.toml` itself is `edition = "2021"`. Rust 1.85 minimum.
- **uv** + **Python 3.10** exactly (`requires-python >=3.10,<3.11`, `.python-version`, `uv.lock`; `package = false`). `uv sync --frozen`. uv can download a standalone CPython 3.10; a system Python 3.10 also works. `workers/requirements.txt` is not the locked source of truth.
- A working **C/C++ toolchain + linker** (`cc`/`gcc` + `g++`/`gcc-c++`, `make`, `pkg-config`/`pkgconf`). `clang` + **libclang** are required on Linux for `bindgen` (`libspa-sys` reads PipeWire headers). `clang` needs its own resource headers (`stdbool.h`, ...); a bare `clang-libs`/`libclang` without the `clang` package is insufficient.
- **Tauri 2 platform prerequisites**: https://v2.tauri.app/start/prerequisites/.
- **`src-tauri/icons/icon.png`** must exist; `tauri::generate_context!()` reads it. Repo ships `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`; add `icon.png` (a 128x128 copy works). Not auto-generated.
- **ONNX Runtime 1.20.0 native library** for native OCR at runtime AND link time. `ppocr-rs 0.7.3` → `ort 2.0.0-rc.9` `load-dynamic`, `ORT_API_VERSION = 20`. `ppocr-rs` features `example-dynamic` + `test-binaries` make `ort-sys` `download-binaries` fetch prebuilt ONNX Runtime **1.20.0** (pyke `ortrs_dylib`, `cu12` on this target) at build time → **network on first build**. `ORT_LIB_LOCATION` / `ORT_DYLIB_PATH` override discovery. Not produced by `pnpm`/`uv`.
- `ppocr-rs` `fetch-models` uses `ureq`; model weights download at first run → network unless pre-seeded (see Packaging).

### Windows-specific (target platform)

- **MSVC Build Tools** (Visual Studio C++ Build Tools, "Desktop development with C++") + Windows SDK; `keyring` `windows-native`; `XCap` `wgc` (Windows Graphics Capture).
- **WebView2** runtime; Tauri also needs it for `pnpm tauri build`.
- **WebView2 + `appmenu`**: no GTK/WebKitGTK on Windows.
- **ONNX Runtime DLLs** `onnxruntime.dll` + `onnxruntime_providers_shared.dll`. `src-tauri/build.rs::copy_ort_dylibs` copies them next to the exe + `deps`, from `CAPTR_ORT_DLL` (a directory) or `%LOCALAPPDATA%\ort.pyke.io\dfbin\x86_64-pc-windows-msvc\<ver>\onnxruntime\lib`. Set `CAPTR_ORT_DLL` if `ort-sys` didn't download there. `ort` finds `onnxruntime.dll` exe-relative; `ORT_DYLIB_PATH` overrides. `keyring` `windows-native`.
- **`keyring` Windows backend**: Windows Credential Manager (no extra package).

### Linux-specific (build-time) — verified on Fedora 43

Core Tauri/GTK/WebKitGTK dev packages (see Tauri prerequisites); names vary. On Fedora:

```
sudo dnf install -y \
  gcc gcc-c++ make cmake pkgconf-pkg-config clang llvm-libs \
  glib2-devel gtk3-devel webkit2gtk4.1-devel libsoup3-devel \
  javascriptcoregtk4.1-devel libappindicator-gtk3-devel librsvg2-devel \
  libxdo-devel openssl-devel atk-devel cairo-devel pango-devel \
  gdk-pixbuf2-devel libseccomp-devel lcms2-devel libxcb-devel libX11-devel \
  libwayland-devel mesa-libgbm-devel mesa-libEGL-devel libdrm-devel \
  pipewire-devel dbus-devel libgssapi_krb5-devel krb5-devel zlib-devel
```

The build **actually fails** without these; the minimum deltas seen in practice are `pipewire-devel` (`libpipewire-0.3`, `libspa-sys`), `clang`, `mesa-libgbm-devel` (`-lgbm`), `libappindicator-gtk3-devel`/ayatana, `webkit2gtk4.1-devel`. On Debian/Ubuntu use `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`, `libssl-dev`, `libpipewire-0.3-dev`, `clang`, `libclang-dev`, `libgbm-dev`, `pkg-config`. `-devel`/`-dev` are build-time only, not needed on end-user machines. `xcap` on Linux pulls PipeWire + Wayland + GBM + EGL for screen capture.
- `keyring` on Linux uses **Secret Service** (`org.freedesktop.secrets` D-Bus): `gnome-keyring` / KWallet / `ksecretservice` + a running session keyring. Without it, keychain reads silently fall back to empty and keychain writes fail. (`keyring windows-native` is a no-op off Windows.)
- A graphical session is required: `DISPLAY` (X11) or `WAYLAND_DISPLAY` + `XDG_SESSION_TYPE`, PipeWire + `xdg-desktop-portal` for Wayland screen capture, `appmenu-gtk-module` optional, `dbus`. Headless builds can `cargo check`/`cargo build` without a display but can't run the app.

### macOS-specific

Tauri prerequisites (Xcode Command Line Tools + SDK); `keyring` apple-native; `libonnxruntime.dylib`. Project is Windows-first and not tested on macOS.

## Runtime environment variables

- `CAPTR_PYTHON`: Python interpreter for workers. Else `<repo>/.venv/{Scripts,bin}/python`, else `python`. Packaged apps should point at a bundled interpreter, not a source `.venv`.
- `CAPTR_MODEL_DIR`: OCR model cache root. Else `$LOCALAPPDATA/captr/ocr-models` (Windows) / `$HOME/captr/ocr-models` (Linux/macOS). Relative values are anchored to the process CWD.
- `ORT_DYLIB_PATH`: explicit ONNX Runtime shared library. Else `ocr/ort.rs` resolves it from `CAPTR_ORT_DLL` / `ORT_LIB_LOCATION`, exe-relative, or the `ort.pyke.io/dfbin` cache (fixes Linux/macOS where `build.rs` only copies DLLs on Windows), then system loader. `ORT_PREFER_DYNAMIC_LINK` (ort-sys, build-time).
- `CAPTR_ORT_DLL`: Windows build-time dir holding `onnxruntime.dll` + `onnxruntime_providers_shared.dll`.
- `CAPTR_OCR_MEMORY_MB` (Python `ocr_worker.py`, default 1536) and `CAPTR_TRANSLATION_MEMORY_MB` (`translation_worker.py`, default 4096): worker self-recycle caps.
- `CAPTR_TRANSLATION_*`, plus `tauri` standard `*_DIR` app dirs; keys stay in OS keychain.
- Vite strict port **1420** (1421 HMR only with `TAURI_DEV_HOST`); leftover `pnpm tauri dev` processes hold 1420 — kill before restarting.

## Packaging / what ships alongside the software

`pnpm tauri build` (`beforeBuildCommand = pnpm build`, `frontendDist = ../dist`, `bundle.active = true`, `targets = "all"`). Dev resolves workers/scripts via compile-time `CARGO_MANIFEST_DIR`; a packaged app **must not** rely on a source checkout. Ship everything below; none is produced by `pnpm`/`uv`.

1. **Frontend `dist/`** built by `pnpm build` (`tsc && vite build`); app icons `src-tauri/icons/` incl. **`icon.png`**, `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`, `icon.icns`. `tauri.conf.json`, `capabilities/`, `src-tauri/gen/` (Tauri-generated, don't hand-edit).
2. **Python translation worker** (native OCR replaces Python OCR; `workers/ocr_worker.py` is reference/fallback, not spawned): package `workers/translation_worker.py`, `workers/memory_guard.py`, `workers/__init__.py` if added, and `scripts/install_argos_package.py`. Today they're resolved `CARGO_MANIFEST_DIR/../workers/...` and `CARGO_MANIFEST_DIR/../scripts/...`; packaged apps must add them as Tauri **`bundle.resources`** / **`externalBin`** and resolve from the app resource dir instead of a source checkout. (`spawn_child_process` `ocr_worker.rs` is **not** a file — native OCR re-execs `current_exe --ocr-worker`.)
3. **Python runtime for translation**: Python **3.10** + locked **`argostranslate==1.9.6`** + `uv.lock` deps (or replace `translation_worker.py` with a **Tauri sidecar / PyInstaller** binary, packaged per OS/arch). Set `CAPTR_PYTHON` to the bundled interpreter; don't require `uv sync`, `.venv`, or `python` on PATH. `workers/` is `package = false`. Note `pyproject.toml` currently also pins `paddlepaddle==2.6.2`, `paddleocr==2.10.0`, `albucore`, `numpy`, `pillow` for the **unused Python OCR reference worker**; trim for production. Point package install + translation at the same bundled Python + writable app-data dir.
4. **ONNX Runtime native library** per OS/arch: Windows `onnxruntime.dll` + `onnxruntime_providers_shared.dll`, Linux `libonnxruntime.so` + `libonnxruntime_providers_shared.so`, macOS `libonnxruntime.dylib`. `ort` `load-dynamic`, ONNX Runtime **1.20.0** / `ORT_API_VERSION 20`, exe-relative or `ORT_DYLIB_PATH`. Windows auto-copies today (`CAPTR_ORT_DLL`); **Linux/macOS do not** — ship it next to the exe. On this `cu12` build, `libonnxruntime_providers_cuda.so`/`..._tensorrt.so` are emitted but only CPU `libonnxruntime` + `..._providers_shared` are required; GPU backends need matching CUDA/TensorRT at runtime. (`test-binaries` prebuilt is `cu12`.)
5. **OCR model weights** (offline-first; `ppocr-rs` `fetch-models` otherwise downloads first run from HuggingFace `PaddlePaddle` + `ureq`):
   - **PP-OCRv6 small** `pp_ocrv6_small`: `det.onnx`, `rec.onnx`, `dict.txt`, `rec_inference.yml`.
   - **PP-OCRv5 mobile rec** script packs `ppocrv5_{arabic,cyrillic,devanagari,korean}`: `rec.onnx`, `inference.yml`, generated `dict.txt` (from `PaddlePaddle/<key>_PP-OCRv5_mobile_rec_onnx`; `model_key` maps `ar→arabic`, `ru→cyrillic`, `hi→devanagari`, `ko→korean`; all other `LANGUAGES`→`v6`).
   Ship under `CAPTR_MODEL_DIR` / packaged path. Default OCR cache `<appdata>/captr/ocr-models`.
6. **Argos Translate language packages**: never auto-downloaded. `.argosmodel` files; installed to `argostranslate` data dir (Linux `~/.local/share/argos-translate`, Windows `%APPDATA%\argos-translate`, macOS `~/Library/Application Support/argos-translate`); `type == "translate"`. `scripts/install_argos_package.py <src> <tgt>` fetches+installs **online** at runtime; offline releases must **pre-seed** `argostranslate.package.install_from_path` output. Pre-install every needed source→target pair (or ship `en→X` + pivot; Argos can route via intermediate `en`). Currently no checksum verification.
7. **WebView runtime for end users**: Windows **WebView2** (`webviewInstallMode`; bundle or rely on system), Linux **WebKitGTK 4.1 + GTK3 + appindicator + librsvg** runtime + PipeWire + portals + D-Bus (native package deps for `.deb`/`.rpm`, or AppImage bundle), macOS WebKit. `-devel`/`-dev` not needed at runtime.
8. **OS keychain** (nothing to ship): Windows Credential Manager, macOS Keychain, Linux Secret Service; service `com.captr.desktop`, `translation-api-key:<provider>`. Never ship keys; `settings.json` in `app_config_dir` never contains API keys. **`settings.json`** itself is user data, not packaged.
9. **`tauri.conf.json` `bundle`**: currently `active=true`, `targets="all"`, no `externalBin`/`resources`/`webviewInstallMode`/signing/updater. Add `resources` for `workers/`, `scripts/`, models, `externalBin` for Python sidecar + `onnxruntime`, explicit per-OS targets. Worker protocol + `CARGO_MANIFEST_DIR` paths (`workers/`, `scripts/`, `.venv`) assume a source layout.
10. **Licensing**: review Tauri, `xcap`, `ppocr-rs`, ONNX Runtime, PaddleOCR/PaddlePaddle + model licenses, Argos Translate + **Argos language-package** licenses, `keyring`, `image`, and font (`@fontsource-variable/noto-sans*`) licenses before redistributing app or weights. Currently no signing/notarization; API keys are user-supplied at runtime.

### Not yet implemented (do not assume packaged)

No `externalBin`, no `resources`, no bundled Python sidecar, no packaged `libonnxruntime`, no pre-seeded OCR/Argos models, no offline bundle, no installer signing/notarization/updater. `docs/IMPLEMENTATION_PLAN.md` "Production sidecar packaging" / M6 is pending; see `docs/DEVELOPMENT_STATUS.md`.
