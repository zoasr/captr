---
version: 2
slug: "src-app-overlay"
primary_target: "src/components/overlay/"
related_targets: ["src/lib/overlay.ts", "src/styles/overlay.css", "src/components/overlay/TranslationRegion.tsx"]
---

THESIS: Each translation is a Sileo card sitting on its source box: the same charcoal, radius, type scale and status accent as the toolbar, with a dashed hairline back to the line it replaced. It is a card because the user chose Sileo's faithful grammar over the earlier ink-plate world.

OWN-WORLD: Charcoal #1c1f1e card, 20px radius, hairline #ffffff14 border, soft shadow. Status chip at the top, `SOURCE → TARGET` uppercase micro-label, large weight-500 headline, compact confidence/latency meta pill, one dashed connector hairline. Accent color is state-bound and shared with the toolbar: green success only, amber busy, blue live, red error.

STORY: A localization pro scans the cards as a set; color and typography tell them which lines are done, which are live, and which need attention, while the source application stays undisturbed underneath.

FIRST VIEWPORT: Two or three cards over frozen OCR boxes on a desktop. Each card's left edge aligns to its source box, the translated headline is shrunk to fit, and the dashed connector points back to the source line. Status toast at top center uses the same card grammar and current accent.

FORM: Sileo Card, faithful grammar, user-directed change from Inked Replacement on 2026-11-28. The status chip + accent recolor is the signature move.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
