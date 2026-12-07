#!/usr/bin/env python3
"""Fetch bundled OCR models into src-tauri/resources/models/ocr/ (packaging Phase 3).

Downloads the exact files the native OCR engine expects in its model root:
- pp_ocrv6_small/{det,rec}.onnx + rec_inference.yml (dict.txt generated below)
- ppocrv5_{arabic,cyrillic,devanagari,korean}/{rec.onnx,inference.yml} (dict.txt generated)

dict.txt generation ports src-tauri/src/ocr/dictionary.rs::dictionary_from_yml exactly.
SHA-256 hashes are pinned in PINNED; unpinned files download and print a hash to pin.
Stdlib only — runs under plain python3 (dev machines and CI).
"""
import hashlib
import pathlib
import sys
import urllib.request

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DEST_ROOT = REPO_ROOT / "src-tauri" / "resources" / "models" / "ocr"
HF = "https://huggingface.co/PaddlePaddle"

# (url, dest relative to DEST_ROOT) — keep in sync with ocr/models.rs + engine.rs.
FILES = [
    (f"{HF}/PP-OCRv6_small_det_onnx/resolve/main/inference.onnx", "pp_ocrv6_small/det.onnx"),
    (f"{HF}/PP-OCRv6_small_rec_onnx/resolve/main/inference.onnx", "pp_ocrv6_small/rec.onnx"),
    (f"{HF}/PP-OCRv6_small_rec_onnx/resolve/main/inference.yml", "pp_ocrv6_small/rec_inference.yml"),
]
for key in ("arabic", "cyrillic", "devanagari", "korean"):
    base = f"{HF}/{key}_PP-OCRv5_mobile_rec_onnx/resolve/main"
    FILES.append((f"{base}/inference.onnx", f"ppocrv5_{key}/rec.onnx"))
    FILES.append((f"{base}/inference.yml", f"ppocrv5_{key}/inference.yml"))

# dest -> sha256 (pinned 2026-12-07 from first fetch; HF repos are immutable per-file via resolve/main but pin anyway).
PINNED = {
    "pp_ocrv6_small/det.onnx": "d73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e",
    "pp_ocrv6_small/rec.onnx": "5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634",
    "pp_ocrv6_small/rec_inference.yml": "ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1",
    "ppocrv5_arabic/rec.onnx": "799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110",
    "ppocrv5_arabic/inference.yml": "21368419e6c016c31db55d316d59e11c128e1913e6e6fe10287084710043d3a6",
    "ppocrv5_cyrillic/rec.onnx": "5371ee1ddaa7983cc62d0818d99e982b6804638c85e4f960d59a574094e172e5",
    "ppocrv5_cyrillic/inference.yml": "5c76cc91fa98410178a09f498db10050d0ec1634a660053d3005ab7be581f501",
    "ppocrv5_devanagari/rec.onnx": "cb789212ce96c69d3e74728ae4309d179281d68cb3945d0616b67cafab41c986",
    "ppocrv5_devanagari/inference.yml": "9bd172dd26440c8ce94d1cde5d5baea6aefdc7cf3c5c8492e0beedef656d4e54",
    "ppocrv5_korean/rec.onnx": "92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08",
    "ppocrv5_korean/inference.yml": "f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998",
}

# (yml dest, dict dest) pairs generated after download.
DICTS = [
    ("pp_ocrv6_small/rec_inference.yml", "pp_ocrv6_small/dict.txt"),
] + [(f"ppocrv5_{k}/inference.yml", f"ppocrv5_{k}/dict.txt")
     for k in ("arabic", "cyrillic", "devanagari", "korean")]


def sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(url: str, dest: pathlib.Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Captr-ModelFetch/1.0"})
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    with urllib.request.urlopen(req, timeout=300) as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    tmp.replace(dest)


def dictionary_from_yml(yaml: str) -> list:
    """Port of dictionary.rs::dictionary_from_yml (trim ASCII end, keep U+3000)."""
    characters = []
    in_dictionary = False
    for line in yaml.splitlines():
        trimmed = line.lstrip().rstrip(" \t\r")
        if not in_dictionary:
            in_dictionary = trimmed.startswith("character_dict:")
            continue
        if trimmed.startswith("- "):
            raw = trimmed[2:]
            if raw.startswith("'") and raw.endswith("'") and len(raw) >= 2:
                character = raw[1:-1].replace("''", "'")
            else:
                character = raw
            characters.append(character)
        elif not trimmed or trimmed.startswith("#"):
            continue
        else:
            break
    return characters


def main() -> int:
    DEST_ROOT.mkdir(parents=True, exist_ok=True)
    total = 0
    for url, rel in FILES:
        dest = DEST_ROOT / rel
        expected = PINNED.get(rel)
        if dest.is_file() and expected and sha256(dest) == expected:
            print(f"ok (pinned) {rel}")
            continue
        if dest.is_file() and not expected:
            print(f"present (unpinned) {rel} sha256={sha256(dest)}")
            continue
        print(f"downloading {rel} <- {url}")
        fetch(url, dest)
        digest = sha256(dest)
        if expected and digest != expected:
            print(f"ERROR sha256 mismatch for {rel}: got {digest}, pinned {expected}", file=sys.stderr)
            return 1
        if not expected:
            print(f"PINME {rel} {digest}")
        total += dest.stat().st_size

    for yml_rel, dict_rel in DICTS:
        yml = DEST_ROOT / yml_rel
        chars = dictionary_from_yml(yml.read_text(encoding="utf-8"))
        if not chars:
            print(f"ERROR no character_dict in {yml_rel}", file=sys.stderr)
            return 1
        # Binary write: text mode on Windows would translate \n -> \r\n.
        # Trailing newline matches ppocr-rs extract_dict_from_yml (writeln! per char).
        (DEST_ROOT / dict_rel).write_bytes(("\n".join(chars) + "\n").encode("utf-8"))
        print(f"dict {dict_rel}: {len(chars)} chars")

    size_mb = sum(p.stat().st_size for p in DEST_ROOT.rglob("*") if p.is_file()) / 1048576
    print(f"done. {DEST_ROOT} total {size_mb:.1f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
