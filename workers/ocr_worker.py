import base64
import io
import json
import os
import sys
import uuid
from contextlib import redirect_stdout

from memory_guard import exceeds_limit

import numpy as np
from PIL import Image
from paddleocr import PaddleOCR

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

OCR_LANGS = {
    "en": "en", "ja": "japan", "zh": "ch", "zh-cht": "chinese_cht",
    "ko": "korean", "ar": "arabic", "fr": "latin", "de": "latin",
    "es": "latin", "ru": "cyrillic", "it": "latin", "pt": "latin",
    "hi": "devanagari", "tr": "latin"
}
ENGINES = {}
MEMORY_LIMIT_MB = int(os.environ.get("SCREEN_TRANSLATOR_OCR_MEMORY_MB", "1536"))


def engine_for(language):
    engine_language = OCR_LANGS.get(language)
    if not engine_language:
        raise ValueError(f"OCR language '{language}' is not configured in this build.")
    if engine_language not in ENGINES:
        with redirect_stdout(sys.stderr):
            # ponytail: keep the classifier loaded — without it PaddleOCR logs to fd 1 and breaks NDJSON; recognize() passes cls=False.
            ENGINES[engine_language] = PaddleOCR(
                use_angle_cls=True, lang=engine_language, show_log=False
            )
    return ENGINES[engine_language]


def recognize(request):
    raw = base64.b64decode(request["imageBase64"])
    image = Image.open(io.BytesIO(raw)).convert("RGB")
    rect = request["rect"]
    x, y = max(0, int(rect["x"])), max(0, int(rect["y"]))
    right = min(image.width, x + int(rect["width"]))
    bottom = min(image.height, y + int(rect["height"]))
    if right <= x or bottom <= y:
        raise ValueError("Selected rectangle is outside the captured image.")
    crop = image.crop((x, y, right, bottom))
    with redirect_stdout(sys.stderr):
        results = engine_for(request.get("sourceLanguage", "en")).ocr(
            np.array(crop), cls=False
        )
    blocks = []
    for line in (results[0] if results and results[0] else []):
        polygon, payload = line
        text, confidence = payload
        blocks.append({
            "id": str(uuid.uuid4()),
            "text": text,
            "confidence": float(confidence),
            "polygon": [[float(p[0]), float(p[1])] for p in polygon]
        })
    return {
        "imageWidth": crop.width,
        "imageHeight": crop.height,
        "blocks": blocks
    }


def handle(request):
    action = request.get("action", "ocr")
    if action == "warm":
        engine_for(request["sourceLanguage"])
        return {"ok": True}
    if action == "ocr":
        return recognize(request)
    raise ValueError(f"Unknown OCR action: {action}")


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            response = json.dumps(handle(json.loads(line)))
        except Exception as exc:
            response = json.dumps({"error": str(exc)})
        print(response, flush=True)
        if exceeds_limit(MEMORY_LIMIT_MB):
            print("Memory cap reached; exiting for restart", file=sys.stderr)
            break


if __name__ == "__main__":
    main()
