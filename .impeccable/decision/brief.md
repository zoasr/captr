THESIS: Captr is a status-reactive Sileo card system. The toolbar is a compact instrument card and each translation is a card of the same family; both change their accent with the state of the work. Green is earned — it means success and nothing else.

OWN-WORLD: Lifted from hiaaryan/sileo `packages/sileo/src`: charcoal #1a1a1a, 16px radius, #ffffff14 hairline, 600ms spring with its `linear(...)` bounce easing, badge/title/button rules (`color-mix(in oklch, tone 20%/15%/25%, transparent)`), blur header swap, and the six state tokens (`success` oklch(.723 .219 142.136), `loading` oklch(.556 0 0), `error` oklch(.637 .237 25.331), `warning` oklch(.795 .184 86.047), `info` oklch(.685 .169 237.323), `action` oklch(.623 .214 259.815)). Green is success only. The `sileo` package is deliberately **not** a dependency — we adopt the grammar, tokens and SVG gooey rendering in our own components rather than shipping their toast runtime.

STORY: The localization pro sees one coherent card language from the toolbar to the translated line. Color tells them at a glance whether the engines are ready, working, live or failed, without reading the labels — and green only appears when something actually succeeded.

FIRST VIEWPORT: A captured region with two or three translated blocks. Each block is a charcoal card over its source box: a status chip at the top, `SOURCE → TARGET` in uppercase micro type, the translation as a large crisp headline, a small confidence/latency pill at the foot, and a hairline dashed connector back to the source line. The toolbar rests as a compact card at the screen edge, grows into its control card on reach, and exposes a settings card when opened.

FORM: Sileo Card, status-reactive, user-directed change from the Inked Replacement thesis and comp B (Ink Console), 2026-11-28. The signature move is the accent change: the whole card family recolors with state.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
