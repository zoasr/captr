import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))
import translation_worker as worker

assert worker.cloud_code("zh-cht") == "zh-TW"
packages = worker.handle({"action": "listPackages"})["packages"]
assert any(
    pkg["sourceLanguage"] == "ja" and pkg["targetLanguage"] == "en"
    for pkg in packages
), packages

try:
    worker.handle({
        "action": "warm",
        "sourceLanguage": "en",
        "targetLanguage": "ja",
        "translationConfig": {"provider": "openai", "model": "gpt-4o-mini"},
    })
except RuntimeError as exc:
    assert "API key" in str(exc), exc
else:
    raise AssertionError("missing OpenAI key should fail warm-up")

print("translation worker OK")
