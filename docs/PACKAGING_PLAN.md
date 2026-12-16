# Captr: Packaging Plan (Phase: pre-release)

Status: planning. No packaging code written yet. Decisions locked 2026-12-07.

## Decisions

| Question | Decision |
|---|---|
| v1 platforms | **Windows x64 only.** Linux/macOS later (existing cfg code stays). |
| Python runtime | **Research Rust port first** (Phase 0 spike, timeboxed). PyInstaller sidecar is the documented fallback if the spike fails its gate. |
| Argos models | **Download on demand** (~100 MB/pair). Nothing translation-model-sized ships in the installer. |
| Distribution | **NSIS per-user installer** (primary) + **portable zip** of the same folder (secondary). Signing/updater deferred (Phase 7). |

## Why packaging doesn't work today

1. `src-tauri/src/workers/paths.rs` resolves workers via `CARGO_MANIFEST_DIR/../workers|scripts`: a source checkout. `python.rs` falls back to repo `.venv`. Neither exists on a user machine.
2. `tauri.conf.json` `bundle` has no `resources`/`externalBin`; `pnpm tauri build` today produces an exe that cannot spawn its translation worker.
3. `build.rs::copy_ort_dylibs` copies `onnxruntime.dll` only next to the *dev* exe, not into the bundle. `ocr/ort.rs` already searches exe-dir first, so a bundled DLL next to `captr.exe` just works.
4. OCR models (`%LOCALAPPDATA%\captr\ocr-models`, ~31 MB v6-small + on-demand script packs) download silently from HuggingFace on first OCR: contradicts the offline story and breaks offline first-run.
5. Dev `.venv` is 1.26 GB; production needs none of PaddleOCR/PaddlePaddle/Torch (native OCR landed). Argos runtime deps are only `argostranslate + ctranslate2 + sentencepiece`.

## Target bundle layout (Windows, after Rust port)

```
Captr/                                  (install dir, per-user NSIS)
  captr.exe                             Tauri app + OCR worker (--ocr-worker re-exec)
                                        + translation worker (--translation-worker re-exec)
  onnxruntime.dll                       bundled, found by ocr/ort.rs exe-dir search
  onnxruntime_providers_shared.dll
  resources/
    models/ocr/                         SEEDED on first run -> app-data (writable)
      pp_ocrv6_small/{det,rec}.onnx, dict.txt, rec_inference.yml
      ppocrv5_{arabic,cyrillic,devanagari,korean}/{rec.onnx,inference.yml,dict.txt}
    licenses/                           THIRD-PARTY notices (see below)

%LOCALAPPDATA%\com.captr.desktop\        (Tauri app_data_dir: user data)
  settings.json                         (already app_config_dir; unchanged)
  ocr-models/                           seeded copies (fallback: download if missing)
  argos/packages/<src>_<tgt>/           extracted .argosmodel dirs, user-downloaded
  argos/index.json                      cached Argos package index
```

If the Phase 0 spike falls back to PyInstaller, the only layout change is one extra
item: `captr-translation\` (onedir freeze) in resources, spawned instead of `--translation-worker`.
Everything else below is engine-agnostic.

## Phase 0: Rust translation spike (timebox: 3 days, gate before any packaging work)

Question: can Rust replace `translation_worker.py`'s *local* provider acceptably?

**Candidate A (preferred): `ct2rs` ≥0.11**: Rust bindings for CTranslate2.
- Keeps `.argosmodel` format: `Translator::with_tokenizer(model_dir, SentencePieceTokenizer::from_file(src.spm, tgt.spm), Config)`, `translate_batch(&sources, …)`.
- Argos zip layout (verify in spike): `model/` (CT2 `model.bin`+`config.json`), SentencePiece `.model` files, `metadata.json`.
- Risks: `ct2rs-sys` builds CTranslate2 via CMake; Windows needs MKL/oneDNN prebuild downloads + possibly `RUSTFLAGS=-C target-feature=+crt-static`; check which runtime DLLs (if any) must ship beside the exe; binary-size and build-time cost on CI.

**Candidate B: `candle-transformers` Marian**: pure Rust, Helsinki OPUS-MT safetensors from HF.
- No Argos compatibility: catalog becomes per-pair HF repos, fp32 weights ~300 MB/pair download (worse than Argos ~100 MB). Generic `config.json` parsing required (candle helpers hardcode a few pairs).
- Only pursue if A fails but B demonstrably builds/runs where A doesn't.

**Rejected:** CT2→ONNX conversion (no tooling exists); hand-written ONNX beam search over `ort` (largest code risk, Candidate C only if A+B both fail).

Spike deliverable (throwaway branch or example binary, not wired into the app):
one pair end-to-end (en→es): download `.argosmodel` from the Argos index
(`https://raw.githubusercontent.com/argosopentech/argospm-index/main/index.json`),
unzip, load, translate 3 fixture sentences, print results + cold-load time + peak RSS.
Compare against the Python worker on the same sentences.

**Exit gate:** correct output, loads in <5 s, peak RSS <2 GB, `cargo build --release`
succeeds on a clean Windows machine/CI runner, shipped runtime DLLs enumerated.
Fail → PyInstaller fallback (freeze `translation_worker.py` onedir, `--exclude-module torch,stanza`,
merge `install_argos_package.py` as a `--install-package` subcommand of the same exe).

## Phase 1: Rust translation worker (productionizes the spike winner)

Keep the NDJSON worker protocol and the subprocess boundary exactly as-is
(`src-tauri/src/workers/protocol.rs`, pool restart-on-pair-change semantics):

- `captr.exe --translation-worker` re-exec, mirroring `--ocr-worker` (`app.rs`, `workers/process.rs`).
  Replaces the `translation_worker.py` sentinel in `workers/paths.rs`.
- Local provider: port `translator_for`/`translate_local` logic : 
  punctuation sentence-split (today's stanza stub), 4000-char chunking, one-pair-at-a-time
  resident model (second pair → exit, host restarts; existing Rust pool already handles this),
  pivot via `en` when no direct pair is installed.
- Package manager in Rust (replaces `scripts/install_argos_package.py`):
  fetch Argos `index.json` (ureq, already a dep) → find `links[0]` for src→tgt →
  download `.argosmodel` → unzip (`zip` crate, new dep) into `app_data_dir/argos/packages/`.
  `listPackages` becomes a directory scan. No Python, no shelling out.
- **Cloud providers must also port** (currently Python urllib in `cloud_translate`:
  OpenAI, LibreTranslate, MyMemory, Google gtx/Cloud, DeepL, Lingva) to ureq in Rust,
  or be dropped from v1: decide at spike gate. This is the hidden scope in "port the worker".
- Degraded startup: `app.rs::setup` currently `?`-fails the whole app if the translation
  worker won't spawn. Packaged first-run must degrade to OCR+cloud instead of dying.

## Phase 2: Path refactor (kill CARGO_MANIFEST_DIR)

- `workers/paths.rs`/`python.rs` deleted or reduced to dev fallback.
- Resolve at `setup()` via Tauri APIs and store in state: `resource_dir()` (bundled models),
  `app_data_dir()` (argos packages, ocr-models seed target). Pass into `Workers`/`model_root()`.
- `#[cfg(debug_assertions)]` keeps today's repo-relative resolution so `pnpm tauri dev` is unchanged.
- `CAPTR_MODEL_DIR`/`ORT_DYLIB_PATH` env overrides stay (highest priority, useful for support).

## Phase 3: Bundle OCR models + ONNX Runtime

- `scripts/fetch_ocr_models.py`: downloads pinned files (v6-small + 4 script packs) with
  SHA-256 manifest into `src-tauri/resources/models/ocr/` (gitignored; fetched by CI/release script, not committed).
- First run: copy resources → `app_data_dir/ocr-models/` if missing (seed), then existing
  `download_if_missing` path remains only as a repair fallback. Offline first-run then works.
- `tauri.conf.json`: `bundle.resources: ["resources/models/**", "resources/licenses/**"]`,
  copy `onnxruntime*.dll` beside the exe at build time (extend `build.rs` or the release script : 
  build.rs copies `target/` dirs today; release script copies into the bundle staging dir).
- Size budget: OCR models ≈70 MB + ORT ≈15 MB + app ≈10–30 MB → installer ≈100–150 MB compressed. Acceptable.

## Phase 4: Bundle config

- `bundle.targets: ["nsis"]` for v1 (portable zip produced by release script from `target/release` + resources, not a Tauri target).
- `bundle.windows.webviewInstallMode`: `downloadBootstrapper` (small installer; needs internet at install) vs `embedBootstrapper` (+~180 MB, fully offline install). Decide with size budget.
- `bundle.windows.nsis.installMode: "currentUser"`, `languages: ["English"]` (add more later).
- Icons already complete (`icon.png` present). Bump `version` per release; it drives installer + updater naming.

## Phase 5: Build orchestration + CI

- `scripts/build-release.ps1` (and `.sh` stub later): `pnpm install --frozen-lockfile` →
  `pnpm build` → fetch OCR models → `pnpm tauri build --target x86_64-pc-windows-msvc` →
  stage portable zip → SHA-256 checksums. Tauri `beforeBuildCommand` stays `pnpm build` only
  (don't freeze/fetch on every dev build).
- GitHub Actions `windows-latest` on tag `v*`: MSVC + CMake env for `ct2rs-sys`, model fetch
  with cache keyed on the manifest hash, `pnpm tauri build`, upload
  `Captr_<version>_x64-setup.exe` + `Captr_<version>_portable.zip` + `SHA256SUMS.txt` to the release.
- CI must build from a clean image: CMake, MSVC, WebView2 (preinstalled on runners), network for
  MKL/model fetches on first build.

## Phase 6: Clean-machine verification (the real exit gate, cf. IMPLEMENTATION_PLAN M8)

Matrix on a fresh Windows VM (no Python/Node/Rust):
1. Offline install (if embedBootstrapper) or install with network; launch.
2. Offline: capture → OCR works (bundled models), local translate reports "install a language pack" cleanly.
3. Online: install en→es pack from Options → translate works; restart app → pack persists; pair switch works.
4. Cloud provider (e.g. LibreTranslate) works without any local pack.
5. Portable zip: unzip elsewhere → same flows (no registry/admin needed).
6. Uninstall → app dir gone; settings/models under app-data remain (documented; offer manual cleanup).
7. Upgrade install over existing install → settings + downloaded packs survive.

## Phase 7: Deferred (explicitly not v1)

- Code signing (SmartScreen warnings until reputation/certificate; Azure Trusted Signing or SignPath for OSS).
- Auto-update (`tauri-plugin-updater` + signed `latest.json` on GitHub Releases).
- Linux `.deb`/AppImage, macOS `.dmg`+notarization, MSIX/Store.
- License audit pass: bundle `resources/licenses/` (Tauri/XCap, PaddleOCR models, ONNX Runtime,
  CTranslate2/MKL if ct2rs wins, Argos package licenses per pair). Track in `docs/`.

## Risks

| Risk | Mitigation |
|---|---|
| `ct2rs-sys` Windows build breaks / huge native deps | Phase 0 gate enumerates DLLs+size; PyInstaller fallback keeps release unblocked |
| Cloud-provider port scope creep | Decide keep/drop at spike gate; local-only v1 is shippable |
| Argos index/download URL changes | Pin index URL constant; checksum downloaded `.argosmodel` against index metadata if present |
| Installer size | WebView2 bootstrapper choice; OCR models are the floor (~70 MB) |
| Single-maintainer FFI crate | Thin bindings over stable CTranslate2 C++ API; fallback path avoids lock-in |

## Next action

Approve Phase 0 spike → branch `spike/rust-translation` → gate review → Phase 1.

## Phase 0 result (2026-12-07, branch `spike/rust-translation`): PASS

Spike crate: `spikes/ct2rs-translation/` (en→es `.argosmodel`, 5 fixtures vs Python baseline).

- **Candidate A (`ct2rs`) works.** `Translator::with_tokenizer(model/, SentencePiece::from_file(shared.spm, shared.spm))`
  loads Argos' single shared SentencePiece model; all 5 outputs correct Spanish (2/5 byte-exact vs Python).
- Load 0.6–0.9 s (Python first call 6.1 s); RSS with model resident **129 MB** (Python ~1 GB).
- **ruy backend**: clean build 4m37s, exe 5.6 MB fully static (system DLLs only, `crt-static`).
  Per-sentence 0.2–1.6 s vs Python/MKL-wheel 0.07–0.12 s.
- **mkl alone fails** on int8 Argos models (`No SGEMM backend on CPU`; needs oneDNN for int8).
  **mkl+ruy**: works, ~20% faster than ruy, exe 26.7 MB, needs `nuget.exe` at build time.
- Batching blocks in one `translate_batch`: 2.38 s/5 sentences vs 3.58 s sequential.

**Decision for Phase 1:** Candidate A, `features = ["sentencepiece", "ruy"]` first (smallest exe,
no NuGet prereq); batch OCR blocks per request; try `dnnl` feature + thread config as the
speed-tuning task before accepting ruy's gap. PyInstaller fallback not needed. Build prereq:
CMake on PATH (VS 2026 Build Tools bundle it on `D:` here; `windows-latest` CI has it).

## Phase 1 result (2026-12-07): DONE

Native Rust translation worker (`src-tauri/src/translation_worker/`) replacing the Python worker:

- `--translation-worker` re-exec serves the unchanged NDJSON protocol
  (`warm`/`translate`/`listPackages`); host spawn is now two native sentinels,
  `workers/python.rs` deleted, no `CAPTR_PYTHON`/`CARGO_MANIFEST_DIR` paths remain.
- Local: ct2rs `ruy` backend, shared-SPM Argos packages, punctuation sentence split,
  batched `translate_batch`, `en` pivot, max-2 resident models then exit-for-host-restart.
- Packages: Rust installer (Argos index → `.argosmodel` download → unzip →
  normalize `translate-xx_yy-*`/`xx_yy` top dir to `<src>_<tgt>`) under
  `%APPDATA%\com.captr.desktop\argos\packages` (`CAPTR_ARGOS_PACKAGES` override).
- Cloud: all 7 providers ported to ureq (OpenAI, LibreTranslate, MyMemory,
  google-gtx, google-cloud, DeepL, Lingva).
- Build: `src-tauri/.cargo/config.toml` sets Windows `crt-static` (ct2rs requirement)
  so plain `cargo build`/`pnpm tauri dev` work; CMake on PATH is now a build prereq.
- Verified: `cargo test` green (incl. new split/clean unit tests + live ignored
  installer test), NDJSON acceptance run vs extracted en→es (warm/translate/list/
  missing-pair), live MyMemory cloud translate. Python workers remain as reference.
- Known gap: `app::setup` still fails hard if a worker spawn fails (degrade-to-OCR
  startup is Phase 6 polish); speed tuning (`dnnl`) still open.

## Phases 3–5 result (2026-12-07): DONE

- **Phase 3 (OCR models):** `scripts/fetch_ocr_models.py` (stdlib-only) downloads pinned
  (SHA-256) v6-small + 4 script packs (65.6 MB) into `src-tauri/resources/models/ocr/`
  (gitignored) and generates `dict.txt` files (v6 dict verified byte-identical to
  ppocr-rs's own extraction). Host `setup()` seeds missing files into the model cache
  from bundle resources before spawning workers (`ocr::models::seed_bundled_models`);
  dev/unbundled runs keep the download fallback. **Cache root moved** to
  `%LOCALAPPDATA%\com.captr.desktop\ocr-models`: the old hand-rolled
  `%LOCALAPPDATA%\captr\ocr-models` collides case-insensitively with the NSIS per-user
  install dir `%LOCALAPPDATA%\Captr\` (found when uninstall left the cache inside the
  install tree).
- **Phase 4 (bundle config):** `bundle.targets: ["nsis"]`; resources map form
  (`resources/models/`→`models/`, `resources/licenses/`→`licenses/`,
  `onnxruntime*.dll`→install root beside the exe, where `ort.rs` already looks);
  `webviewInstallMode: downloadBootstrapper`; NSIS `currentUser`, English.
- **Phase 5 (pipeline):** `scripts/build-release.ps1` (pnpm install → fetch models →
  stage ORT DLLs → `tauri build` → installer + portable zip + SHA256SUMS in
  `release-artifacts/`; auto-discovers VS-bundled CMake via vswhere) and
  `.github/workflows/release.yml` (tag `v*` / manual dispatch, `windows-latest`,
  cargo + model caches, artifact upload, GitHub release publish).
- **Verified locally end-to-end:** release build produced
  `Captr_0.1.0_x64-setup.exe` (80.5 MB) and `Captr_0.1.0_portable-x64.zip` (85.7 MB);
  portable zip worker NDJSON test passes; portable + installed launches seed the model
  cache from bundle resources; silent NSIS install → seeded launch → silent uninstall
  leaves user data (settings/cache) intact. CI itself is untested until the first tag push.
- Signing + updater remain Phase 7. Clean-VM matrix is Phase 6.

## Phase 6/7 result (2026-12-07)

- **dnnl adopted, MKL dropped** (Phase 1 tuning item): dnnl+mkl spike-verified at
  0.69 s/5 sentences batched vs ruy 2.38 s (Python warm ~0.4 s). App ct2rs features
  switched to `sentencepiece+dnnl` only (MKL is proprietary: incompatible with
  SignPath Foundation's OSS-only components rule; see `docs/SIGNING.md`).
  dnnl-only spike-verified after the switch (batch 0.61 s/5, exe 35.7 MB, no
  SGEMM issue); release script stages `VCOMP140.DLL` (OpenMP runtime) beside the exe.
  oneDNN MIT vendored in `THIRD-PARTY-NOTICES.md`.
- **Phase 6 (clean-machine simulation, local):** worker passes with a system-only
  PATH (no python/node/cargo/cmake); silent NSIS install → seeded launch →
  same-version reinstall preserves `settings.json` + downloaded Argos packs →
  silent uninstall removes the install dir but keeps user data. A true clean-VM /
  offline-install test remains open (`downloadBootstrapper` kept: WebView2 is
  preinstalled on virtually all supported Windows; embed adds ~180 MB).
- **Phase 7 (signing + updater):** updater plugin wired (silent check/install/restart
  on startup, release builds), minisign keypair generated (private key outside the
  repo + GitHub secret `TAURI_SIGNING_PRIVATE_KEY`; pubkey in `tauri.conf.json`,
  endpoint = GitHub Releases `latest.json`). `createUpdaterArtifacts` is enabled by
  `build-release.ps1` only when the key env is present. Authenticode plumbing ready
  (`-SigningThumbprint` + CI import from `WINDOWS_PFX_*` secrets) but no certificate
  exists yet: builds are unsigned until one is supplied.
- **CI:** workflow verified end-to-end on `windows-latest` (2026-12-07, ruy and
  dnnl+mkl backends): cold-cache ORT download fallback, model fetch, NSIS build,
  artifact upload all pass (~30 min cold). Bugs found by real runs and fixed:
  secrets-in-`if`, cold ort cache, updater-artifact collect path.
- **Prerelease policy (2026-12-16, alpha):** releases are prereleases until
  declared stable: tags containing `-` (e.g. `v0.1.0-alpha.1`, superseding
  `v0.1.0-beta.1`) publish as GitHub prereleases named `Captr <tag>`, with the
  matching `CHANGELOG.md` section as the release body; a plain stable tag
  (e.g. `v0.2.0`) publishes normally and becomes the updater endpoint's
  "latest". While only prereleases exist the updater endpoint does not
  resolve (updater dormant): expected during alpha/beta.
