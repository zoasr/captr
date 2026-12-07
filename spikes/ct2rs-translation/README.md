# Spike: Rust translation via ct2rs (Phase 0)

Throwaway spike for `docs/PACKAGING_PLAN.md` Phase 0. Question: can Rust
(`ct2rs` → CTranslate2) replace `workers/translation_worker.py`'s local Argos
provider acceptably, so the packaged app ships zero Python?

## What it does

Loads an extracted `.argosmodel` (en→es) with
`Translator::with_tokenizer(model/, SentencePieceTokenizer::from_file(sentencepiece.model, sentencepiece.model))`
(Argos ships one shared SentencePiece model) and translates the same 5 fixture
sentences as the Python baseline (`argostranslate.translate.translate`), printing
load time, per-sentence time, and exact-match vs Python.

## Build / run (Windows, this machine)

```powershell
$env:PATH = 'D:\Microsoft Visual Studio\18\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;' + $env:PATH
$env:RUSTFLAGS = '-C target-feature=+crt-static'
cargo build --release   # ct2rs-sys compiles CTranslate2 + SentencePiece from source via CMake
$env:SPIKE_BEAM = '5'   # optional; ct2rs default is 2, Python CT2 default is 5
.\target\release\captr-ct2rs-spike.exe <extracted-en_es-dir> <fixtures.json>
```

Prereq found during spike: `cmake` must be on PATH (VS 2026 Build Tools bundle one;
GitHub `windows-latest` runners have it). `ct2rs` features here are intentionally
minimal: `default-features = false, features = ["sentencepiece", "ruy"]` (CPU-only,
no CUDA/MKL downloads).

## Gate (from PACKAGING_PLAN.md)

Correct output · load <5 s · peak RSS <2 GB · clean release build ·
runtime DLLs enumerated. Fail → PyInstaller sidecar fallback.

## Findings

### ruy backend (`features = ["sentencepiece", "ruy"]`) — build 4m37s clean

- Model load: **0.6–0.9 s** (Python baseline first call 6.1 s incl. stanza/torch import).
- Output: all 5 fixtures correct Spanish; 2/5 byte-exact vs Python (beam 2 and 5
  identical — diffs are ruy-vs-MKL int8 numerics flipping near-tie tokens,
  e.g. `perro`→`perrito`, plus Argos' stanza sentence-splitting vs whole-block input).
- Per-sentence: 0.13–1.6 s (Python/MKL wheel: 0.07–0.12 s) — ruy is ~10× slower.
- Peak RSS with model resident: **129 MB** (Python worker ~1 GB/pair).
- Exe: **5.6 MB, statically linked** — only system DLLs (KERNEL32/ntdll/api-ms-win-core-synch).
  Nothing extra to ship. `RUSTFLAGS=-C target-feature=+crt-static` required on Windows.

### mkl backend — alone it FAILS on Argos int8 models

Requires `nuget.exe` on PATH (`intel-onemkl-prebuild` downloads Intel's static
MKL NuGet package at build time; GitHub `windows-latest` runners include it,
this machine needed the standalone exe dropped on PATH). Build 6m46s, exe
26.3 MB, still only system DLLs — but at runtime:
`The compute type inferred from the saved model is int8_float32, but the target
device or backend do not support efficient int8_float32... converted to float32`
then `Error: No SGEMM backend on CPU`. MKL-only has no int8 GEMM path; Python's
wheel gets int8 speed from oneDNN (`dnnl` feature).

### mkl + ruy combo — works, ~20% faster, +21 MB

Build 3m32s (incremental), exe 26.7 MB. Per-sentence 0.18–1.25 s vs ruy-only
0.20–1.58 s. Batching all 5 sentences in one `translate_batch`: 2.38 s total
(vs 3.58 s sequential) — Phase 1 worker should batch OCR blocks.

### dnnl-only — works, fastest batched, smallest (ADOPTED for the app)

Build 8m53s at jobs=2, exe 35.7 MB, deps incl. `VCOMP140.DLL` (OpenMP).
Batch all 5: **0.609 s** (dnnl+mkl: 0.687 s; ruy: 2.38 s). No SGEMM failure —
oneDNN matmul covers int8+float GEMM alone. MKL dropped because it is
proprietary and SignPath Foundation signing requires OSS-only components.

### dnnl + mkl combo — works, ~3.5× ruy batched (superseded by dnnl-only)

Build 16m50s at `CARGO_BUILD_JOBS=2` on a 7.9 GB machine (oneDNN compiles from
source; needs `nuget.exe` for the MKL prebuild and several GB of disk in
CARGO_HOME). Exe 56.8 MB. Runtime deps: system DLLs + `VCOMP140.DLL` (OpenMP —
must ship beside the exe). Batch all 5 sentences: **0.687 s** (vs ruy 2.38 s,
Python warm ~0.4 s); per-sentence 0.18–0.45 s. Outputs identical to the other
backends (same 2/5 exact vs Python). Adopted in `src-tauri/Cargo.toml`
(`features = ["sentencepiece", "dnnl", "mkl"]`) + VCOMP140 staging in
`scripts/build-release.ps1`.

## Verdict: PASS (gate criteria met)

Correct output (2/5 byte-exact, all 5 semantically correct) · load 0.6–0.9 s ·
RSS 129 MB · clean release build · DLLs enumerated (system only, static).

**Phase 1 recommendation (superseded):** ship `features = ["sentencepiece", "ruy"]`
(5.6 MB exe, no NuGet CI prereq), batch blocks per request, and treat speed as
a Phase 1 tuning item: try the `dnnl` feature (oneDNN, what Python's wheel
uses) and `Config::num_threads_per_replica` before accepting ruy's ~8× gap
vs Python (0.07–0.12 s/block). The `mkl+ruy` combo is the fallback if `dnnl`
doesn't pan out. Committed `Cargo.toml` is the ruy-only config.

**Adopted (2026-12-07):** `dnnl+mkl` (see above) — the app ships
`features = ["sentencepiece", "dnnl", "mkl"]`, batches blocks, and stages
`VCOMP140.DLL` via the release script. This spike's `Cargo.toml` matches.
