#!/usr/bin/env python3
"""Vendor third-party license texts into src-tauri/resources/licenses/ (packaging Phase 7).

Tries main/master branches per component; first HTTP 200 wins. Stdlib only.
Re-run when dependencies change. THIRD-PARTY-NOTICES.md is hand-maintained.
"""
import pathlib
import sys
import urllib.request

DEST = pathlib.Path(__file__).resolve().parent.parent / "src-tauri" / "resources" / "licenses"

def raw(repo: str, *paths: str) -> str:
    return f"https://raw.githubusercontent.com/{repo}/{{branch}}/{paths[0]}" if len(paths) == 1 else None

# (output filename, [candidate URLs])
FILES = [
    # Tauri vendored from the local crates.io source (tauri-2.12.7/LICENSE-MIT,
    # LICENSE-APACHE-2.0) — repo-root raw URLs 404; adjust if that changes.
    ("tauri-MIT.txt", [
        "https://raw.githubusercontent.com/tauri-apps/tauri/dev/crates/tauri/LICENSE-MIT",
    ]),
    ("tauri-APACHE.txt", [
        "https://raw.githubusercontent.com/tauri-apps/tauri/dev/crates/tauri/LICENSE-APACHE-2.0",
    ]),
    ("xcap-APACHE.txt", [
        "https://raw.githubusercontent.com/nashaofu/xcap/main/LICENSE",
        "https://raw.githubusercontent.com/nashaofu/xcap/master/LICENSE",
    ]),
    ("ppocr-rs-APACHE.txt", [
        "https://raw.githubusercontent.com/dariofinardi/PaddleOCR-OCR-rs/main/LICENSE",
        "https://raw.githubusercontent.com/dariofinardi/PaddleOCR-OCR-rs/master/LICENSE",
        "https://raw.githubusercontent.com/dariofinardi/PaddleOCR-OCR-rs/main/LICENSE.txt",
    ]),
    # microsoft/onnxruntime went private (Nov 2026); tag URL may 404 — the vendored
    # onnxruntime-MIT.txt in-tree is the standard Microsoft MIT text (see notices).
    ("onnxruntime-MIT.txt", [
        "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.21.1/LICENSE",
    ]),
    ("paddleocr-APACHE.txt", [
        "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/LICENSE",
        "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/release/2.10/LICENSE",
    ]),
    ("ctranslate2-MIT.txt", [
        "https://raw.githubusercontent.com/OpenNMT/CTranslate2/master/LICENSE",
        "https://raw.githubusercontent.com/OpenNMT/CTranslate2/main/LICENSE",
    ]),
    ("ct2rs-MIT.txt", [
        "https://raw.githubusercontent.com/jkawamoto/ctranslate2-rs/master/LICENSE",
        "https://raw.githubusercontent.com/jkawamoto/ctranslate2-rs/main/LICENSE-MIT",
    ]),
    ("ruy-APACHE.txt", [
        "https://raw.githubusercontent.com/google/ruy/master/LICENSE",
    ]),
    ("oneDNN-MIT.txt", [
        "https://raw.githubusercontent.com/uxlfoundation/oneDNN/main/LICENSE",
    ]),
    # Intel oneMKL: no stable raw LICENSE URL (NuGet static package terms);
    # see THIRD-PARTY-NOTICES.md note 2. Not vendored.
    ("sentencepiece-APACHE.txt", [
        "https://raw.githubusercontent.com/google/sentencepiece/master/LICENSE",
    ]),
    ("noto-OFL.txt", [
        "https://raw.githubusercontent.com/google/fonts/main/ofl/notosans/OFL.txt",
    ]),
]


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Captr-LicenseFetch/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main() -> int:
    DEST.mkdir(parents=True, exist_ok=True)
    failures = []
    for name, urls in FILES:
        data = None
        for url in urls:
            try:
                data = fetch(url)
                print(f"ok {name} <- {url} ({len(data)} bytes)")
                break
            except Exception as e:  # noqa: BLE001 - report and try next candidate
                print(f"miss {name} <- {url}: {e}")
        if data is None:
            failures.append(name)
        else:
            (DEST / name).write_bytes(data)
    if failures:
        print(f"FAILED: {failures}", file=sys.stderr)
        return 1
    print("all licenses vendored")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
