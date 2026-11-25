"""Run: .venv\\Scripts\\python.exe workers\\test_translation_worker.py"""

import translation_worker as w


class FakeTranslation:
    def __init__(self):
        self.calls = []

    def translate(self, text):
        self.calls.append(text)
        return text


fake = FakeTranslation()
long_text = " ".join(f"Sentence number {i} is unique." for i in range(5000))
w.translate_local(fake, long_text)
assert len(fake.calls) > 1, fake.calls
assert all(len(call) <= w.MAX_CHUNK_CHARS + 64 for call in fake.calls), [
    len(call) for call in fake.calls
]
assert " ".join(fake.calls).split() == long_text.split()
assert w.translate_local(fake, "one short line") == "one short line"
print("ok", len(fake.calls), "chunks")
