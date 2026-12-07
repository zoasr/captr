import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from urllib.error import HTTPError, URLError

from memory_guard import exceeds_limit

# argostranslate imports stanza, which pulls in torch (~530 MB) only to split
# sentences. Screen blocks are short, so a punctuation split is enough.
# ponytail: no NLP sentence model; restore real stanza if long prose degrades.
import types

if "stanza" not in sys.modules:
    _stanza = types.ModuleType("stanza")

    class _Pipeline:
        def __init__(self, *args, **kwargs):
            pass

        def __call__(self, text):
            return types.SimpleNamespace(
                sentences=[
                    types.SimpleNamespace(text=part)
                    for part in re.split(r"(?<=[.!?。！？])\s+", text)
                    if part.strip()
                ]
            )

    _stanza.Pipeline = _Pipeline
    sys.modules["stanza"] = _stanza

import argostranslate.package
import argostranslate.translate

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

TRANSLATORS = {}
# Safety valve for runaway growth, not a target: a loaded Argos pair is ~1 GB
# private, so the old 1024 cap recycled a healthy worker after every request.
MEMORY_LIMIT_MB = int(os.environ.get("CAPTR_TRANSLATION_MEMORY_MB", "4096"))
CLOUD_LANG_CODES = {"zh-cht": "zh-TW"}
OPENAI_DEFAULT = "https://api.openai.com/v1"
LIBRETRANSLATE_DEFAULT = "https://libretranslate.com"
MYMEMORY_DEFAULT = "https://api.mymemory.translated.net"
GOOGLE_GTX_DEFAULT = "https://translate.googleapis.com"
GOOGLE_CLOUD_DEFAULT = "https://translation.googleapis.com"
DEEPL_DEFAULT = "https://api-free.deepl.com"
LINGVA_DEFAULT = "https://lingva.dialectapp.org"
MAX_CHUNK_CHARS = 4000


def cloud_code(code):
    return CLOUD_LANG_CODES.get(code, code)


def google_code(code):
    # Google-family APIs (gtx, Cloud, MyMemory, Lingva) distinguish zh variants.
    return {"zh": "zh-CN", "zh-cht": "zh-TW"}.get(code, code)


def deepl_code(code, target=False):
    # ponytail: fixed variants (EN-GB/PT-PT/ZH-HANS) — app lang list is unregionalised.
    if target:
        variants = {"en": "EN-GB", "pt": "PT-PT", "zh": "ZH-HANS", "zh-cht": "ZH-HANT"}
    else:
        variants = {"zh": "ZH", "zh-cht": "ZH"}
    return variants.get(code, code.upper())


def clean_text(text):
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def read_json(request, timeout=30):
    request.add_header("User-Agent", "Captr-Translation/1.0")  # python-urllib UA is bot-blocked (CF 403/1010)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
    except URLError as exc:
        raise RuntimeError(f"Could not reach translation endpoint: {exc.reason}") from exc


def cloud_translate(text, source, target, config, timeout=30):
    provider = config.get("provider", "local")
    api_key = config.get("apiKey") or ""
    endpoint = (config.get("endpoint") or "").strip().rstrip("/")

    if provider == "openai":
        endpoint = endpoint or OPENAI_DEFAULT
        model = config.get("model") or ""
        if not api_key:
            raise RuntimeError("OpenAI API key is missing in translation options")
        if not model:
            raise RuntimeError("OpenAI model is missing in translation options")
        body = {
            "model": model,
            "temperature": 0,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        f"Translate the user's text from {cloud_code(source)} to "
                        f"{cloud_code(target)}. Return only the translation."
                    ),
                },
                {"role": "user", "content": text},
            ],
        }
        request = urllib.request.Request(
            f"{endpoint}/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
        )
        payload = read_json(request, timeout)
        return payload["choices"][0]["message"]["content"].strip()

    if provider == "libretranslate":
        endpoint = endpoint or LIBRETRANSLATE_DEFAULT
        data = {
            "q": text,
            "source": cloud_code(source),
            "target": cloud_code(target),
        }
        if api_key:
            data["api_key"] = api_key
        request = urllib.request.Request(
            f"{endpoint}/translate",
            data=urllib.parse.urlencode(data).encode("utf-8"),
        )
        payload = read_json(request, timeout)
        return payload["translatedText"]

    if provider == "mymemory":
        endpoint = endpoint or MYMEMORY_DEFAULT
        params = {"q": text, "langpair": f"{google_code(source)}|{google_code(target)}"}
        if api_key:  # apiKey field carries the contact email in the UI for this provider
            params["de"] = api_key
        url = f"{endpoint}/get?{urllib.parse.urlencode(params)}"
        payload = read_json(urllib.request.Request(url), timeout)
        if str(payload.get("responseStatus")) != "200":
            raise RuntimeError(payload.get("responseDetails") or "MyMemory request failed")
        return payload["responseData"]["translatedText"]

    if provider == "google-gtx":
        # ponytail: unofficial Google endpoint, no key/SLA; may be blocked or change shape.
        endpoint = endpoint or GOOGLE_GTX_DEFAULT
        params = {
            "client": "gtx", "sl": google_code(source), "tl": google_code(target),
            "dt": "t", "q": text,
        }
        url = f"{endpoint}/translate_a/single?{urllib.parse.urlencode(params)}"
        payload = read_json(urllib.request.Request(url), timeout)
        return "".join(chunk[0] for chunk in payload[0] if chunk and chunk[0])

    if provider == "google-cloud":
        if not api_key:
            raise RuntimeError("Google Cloud API key is missing in translation options")
        endpoint = endpoint or GOOGLE_CLOUD_DEFAULT
        body = {
            "q": text, "source": google_code(source), "target": google_code(target),
            "format": "text",
        }
        url = f"{endpoint}/language/translate/v2?key={urllib.parse.quote(api_key, safe='')}"
        request = urllib.request.Request(
            url, data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        payload = read_json(request, timeout)
        return payload["translations"][0]["translatedText"]

    if provider == "deepl":
        if not api_key:
            raise RuntimeError("DeepL API key is missing in translation options")
        endpoint = endpoint or DEEPL_DEFAULT
        data = urllib.parse.urlencode({
            "text": text,
            "source_lang": deepl_code(source),
            "target_lang": deepl_code(target, target=True),
        }).encode("utf-8")
        request = urllib.request.Request(
            f"{endpoint}/v2/translate", data=data,
            headers={
                "Authorization": f"DeepL-Auth-Key {api_key}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        payload = read_json(request, timeout)
        return payload["translations"][0]["text"]

    if provider == "lingva":
        endpoint = endpoint or LINGVA_DEFAULT
        query = urllib.parse.quote(text, safe="")
        url = f"{endpoint}/api/v1/{google_code(source)}/{google_code(target)}/{query}"
        payload = read_json(urllib.request.Request(url), timeout)
        if payload.get("error"):
            raise RuntimeError(payload["error"])
        return payload["translation"]

    raise RuntimeError(f"Unknown translation provider: {provider}")


def validate_cloud_config(config):
    provider = config.get("provider", "local")
    if provider == "openai":
        if not config.get("apiKey"):
            raise RuntimeError("OpenAI API key is missing in translation options")
        if not config.get("model"):
            raise RuntimeError("OpenAI model is missing in translation options")
    elif provider == "google-cloud" and not config.get("apiKey"):
        raise RuntimeError("Google Cloud API key is missing in translation options")
    elif provider == "deepl" and not config.get("apiKey"):
        raise RuntimeError("DeepL API key is missing in translation options")
    elif provider not in (
        "local", "libretranslate", "mymemory", "google-gtx", "google-cloud", "deepl", "lingva",
    ):
        raise RuntimeError(f"Unknown translation provider: {provider}")


def translator_for(source, target):
    key = (source, target)
    if key not in TRANSLATORS:
        if TRANSLATORS:
            # ctranslate2/MKL never returns a model's memory to the OS, so a
            # second pair OOMs on small machines. Exit; the Rust host restarts
            # us fresh and retries with only the requested pair loaded.
            sys.exit(0)
        installed = argostranslate.translate.get_installed_languages()
        source_lang = next((lang for lang in installed if lang.code == source), None)
        target_lang = next((lang for lang in installed if lang.code == target), None)
        if source_lang is None or target_lang is None:
            raise RuntimeError(
                f"Missing installed language package: {source} -> {target}. "
                "Install it from Translation options."
            )
        TRANSLATORS[key] = source_lang.get_translation(target_lang)
    return TRANSLATORS[key]


def translate_local(translation, text):
    # Argos batches every sentence in one call; a huge block then allocates the
    # whole batch at once and OOMs. Translate sentence-aligned chunks instead.
    if len(text) <= MAX_CHUNK_CHARS:
        return translation.translate(text)
    chunks, current = [], ""
    for part in re.split(r"(?<=[.!?。！？])\s+", text):
        if current and len(current) + len(part) + 1 > MAX_CHUNK_CHARS:
            chunks.append(current)
            current = part
        else:
            current = f"{current} {part}".strip()
    if current:
        chunks.append(current)
    return " ".join(translation.translate(chunk) for chunk in chunks)


def handle(request):
    action = request.get("action")
    if action == "listPackages":
        packages = argostranslate.package.get_installed_packages()
        return {
            "packages": [
                {"sourceLanguage": pkg.from_code, "targetLanguage": pkg.to_code}
                for pkg in packages
                if pkg.type == "translate"
            ]
        }

    source = request["sourceLanguage"]
    target = request["targetLanguage"]
    config = request.get("translationConfig") or {}
    provider = config.get("provider", "local")

    if action == "warm":
        if provider == "local":
            translation = translator_for(source, target)
            translation.translate("a")  # force sentencepiece/model load before first use
        else:
            validate_cloud_config(config)
            # Probe: endpoint reachable + credentials/model/pair accepted,
            # before the user commits to selecting an area. Result discarded.
            # ponytail: one tiny request per prepare; real health endpoints
            # per provider only if this ever costs too much quota.
            cloud_translate("a", source, target, config, timeout=10)
        return {"ok": True}

    results = []
    for block in request["blocks"]:
        text = block.get("text") or ""
        if not isinstance(text, str):
            text = str(text)
        text = clean_text(text)
        # Punctuation and separators make Argos emit repeated glyph rows.
        if not any(character.isalnum() for character in text):
            continue
        if provider == "local":
            translated = translate_local(translator_for(source, target), text)
        else:
            translated = cloud_translate(text, source, target, config)
        translated = clean_text(translated)
        # ponytail: catch empty/hallucinated output; show the source instead of noise.
        if not translated or len(translated) > max(len(text) * 4 + 120, 240):
            translated = text
        results.append({
            "blockId": block.get("id", ""),
            "original": text,
            "translated": translated,
            "sourceLanguage": source,
            "targetLanguage": target
        })
    return {"translations": results}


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
