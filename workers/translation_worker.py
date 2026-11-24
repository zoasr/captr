import json
import sys
import urllib.parse
import urllib.request
from urllib.error import HTTPError, URLError

import argostranslate.package
import argostranslate.translate

sys.stdout.reconfigure(encoding="utf-8")

TRANSLATORS = {}
CLOUD_LANG_CODES = {"zh-cht": "zh-TW"}
OPENAI_DEFAULT = "https://api.openai.com/v1"
LIBRETRANSLATE_DEFAULT = "https://translate.argosopentech.com"


def cloud_code(code):
    return CLOUD_LANG_CODES.get(code, code)


def read_json(request):
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
    except URLError as exc:
        raise RuntimeError(f"Could not reach translation endpoint: {exc.reason}") from exc


def cloud_translate(text, source, target, config):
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
        payload = read_json(request)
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
        payload = read_json(request)
        return payload["translatedText"]

    raise RuntimeError(f"Unknown translation provider: {provider}")


def validate_cloud_config(config):
    provider = config.get("provider", "local")
    if provider == "openai":
        if not config.get("apiKey"):
            raise RuntimeError("OpenAI API key is missing in translation options")
        if not config.get("model"):
            raise RuntimeError("OpenAI model is missing in translation options")
    elif provider != "local" and provider != "libretranslate":
        raise RuntimeError(f"Unknown translation provider: {provider}")


def translator_for(source, target):
    key = (source, target)
    if key not in TRANSLATORS:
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
        return {"ok": True}

    results = []
    for block in request["blocks"]:
        text = block.get("text") or ""
        if not isinstance(text, str):
            text = str(text)
        if provider == "local":
            translated = translator_for(source, target).translate(text)
        else:
            translated = cloud_translate(text, source, target, config)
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


if __name__ == "__main__":
    main()
