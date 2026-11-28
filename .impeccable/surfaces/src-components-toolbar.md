---
version: 2
slug: "src-components-toolbar"
primary_target: "src/components/toolbar/"
related_targets: ["src/components/ui/", "src/styles/island.css", "src/styles/index.css"]
---

THESIS: The toolbar is a Sileo instrument card: charcoal, rounded, status-reactive. It reads as the same object family as the translation cards, and its accent color is the state of the work.

OWN-WORLD: Charcoal #1c1f1e, 20px radius, hairline light border, soft shadow, white type, compact uppercase micro-labels. Accent from `--panel-accent`: green only for ready/success, amber for busy/install, blue for live, red for error, gray for warming. The accent appears on the top rule, status chip, segmented pill and primary action — never as a colored glow.

STORY: The user reaches to the screen edge; the card opens, its accent already telling them whether the engines are ready. After capture it retreats to a pill carrying one status dot.

FIRST VIEWPORT: 300×48 pill docked right: accent tick, source→target selects, mode select, primary action, clear, expand, status dot. Hover → 340×128 control card with segmented Live/Once, gear, labeled primary, and a status slip. Options → 340×430 with a scrolling settings card. All shapes remain native Tauri window resizes driven by `useToolbarPanel.ts`.

FORM: Sileo Card, status-reactive. Supersedes the Ink Console comp B at the user's direction change on 2026-11-28. The accent recolor is the signature move on this surface.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
