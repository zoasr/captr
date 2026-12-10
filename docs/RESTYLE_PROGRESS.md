# Frontend restyle progress

Tracking the component split and the Dynamic Island / Sileo-inspired restyle.

## Chosen direction

**Sileo card language, status-reactive (user direction change 2026-11-28):** both the
toolbar and the translation cards use hiaaryan/sileo's real implementation tokens —
charcoal #1a1a1a, radius 16, 600ms bounce spring with its `linear(...)` easing, six
oklch state tokens, `color-mix` badge/title/button fills and blur header swaps. Green is
success only; every other state maps to its own Sileo token. The native window-resize
morph in `useToolbarPanel.ts` remains the source of truth for panel shape.

Stack: Tailwind v4 + shadcn/ui (Base UI primitive library) + Motion. The `sileo` npm
package was tried and removed at the user's request — we adopt its CSS/SVG grammar in
our own components rather than shipping its toast runtime. A full CSS-led island
(fixed-size transparent window + `setIgnoreCursorEvents`) is explicitly out of scope.

## Done

### Component split (behavior-preserving)

- [x] Split the 1,347-line `src/App.tsx` into `src/components/{ui,toolbar,overlay}/`,
  `src/hooks/`, `src/lib/`, `src/constants.ts`; `App.tsx` is now an 8-line router.
- [x] Split the old `styles.css` into base/toolbar/overlay sections (cascade order
  preserved), then removed the toolbar section in favor of the Tailwind/island styling
  below. `src/styles/` now contains `index.css`, `base.css`, `island.css`, `overlay.css`.
- [x] Updated `AGENTS.md` with the new frontend layout and invoke call sites.

### Restyle tooling

- [x] Installed Tailwind v4 + `@tailwindcss/vite`; added the Vite plugin and a
  `@/*` → `./src/*` path alias (TypeScript 7 removed `baseUrl`).
- [x] Ran `shadcn init --template vite --base base -p nova` and
  `shadcn add button badge input label toggle-group tooltip`. There is no shadcn skill
  installed in this environment, so the CLI was used directly.
- [x] `components.json` records `style: base-nova`, Base UI primitives, Tailwind v4,
  lucide icons and the `@/` aliases. Generated primitives live in `src/components/ui/`.
- [x] Installed Motion, lucide-react, `tw-animate-css`, `class-variance-authority`,
  `clsx`, `tailwind-merge`, `cn`, and `@base-ui/react`. Removed the Radix packages and
  Geist font left over from the initial hand-rolled attempt.
- [x] Reconciled the CLI's global CSS: removed the opaque `body` background (both Tauri
  windows are transparent), removed the Geist font override (Noto Sans stack stays),
  added `class="dark"` to `<html>`, and renamed our custom tokens to avoid collisions
  with shadcn's `--color-accent`.

### Card visual language

- [x] `src/styles/island.css`: Sileo-derived state tokens, 600ms bounce spring easing,
  16px radius, `#1a1a1a` surface, `color-mix` badge/button grammar, status accent rule,
  reduced-motion guards. The earlier glass/goo-blob layer and shimmer were removed.
- [x] Toolbar panels restyled with Tailwind + shadcn Base UI primitives:
  `PrimaryPanel`, `OptionsPanel`, `StatusPanel`, `PillPanel`, `PeekPanel`.
- [x] Motion: `AnimatePresence` fade/scale/blur morphs between full/pill/peek,
  `layoutId` sliding indicator in the Live/Once segmented control, springy button
  presses, pulsing live dot. `useReducedMotion()` is honored everywhere.
- [x] Overlay toast restyled as a glass pill with a slide-in animation; OCR/crop math
  in `src/lib/overlay.ts` untouched.

## Impeccable design pass (2026-11-28)

- [x] Wrote the hybrid brief to `.impeccable/decision/brief.md` and a toolbar surface
      doc to `.impeccable/surfaces/src-components-toolbar.md`.
- [x] Image generation failed with `Invalid credential` for all three comps, so used the
      workflow's drawn-wireframe fallback: `.impeccable/mocks/comps/comp-{a,b,c}.html`
      plus JSON sidecars with prompts/wireframes. Served at `http://127.0.0.1:1423/`.
- [x] User approved **comp B (Ink Console)**; sidecar `approved: true`, comp gate in
      `.impeccable/build/state.json` marked ok with 3 comps / 1 approved.
- [x] User then redirected to **Sileo card language on both surfaces**; comp B and the
      Inked Replacement thesis are superseded and recorded in `.impeccable/`.
- [x] Read the actual Sileo source (`packages/sileo/src/{constants.ts,styles.css,sileo.tsx,toast.tsx}`
      and `lib/toast-demos.tsx`). Its unique rendering is an **SVG gooey filter**
      (`feGaussianBlur` + `feColorMatrix` alpha matrix `0 0 0 20 -10` + `feComposite atop`)
      over two Motion-animated rects (pill + expanding body), with a crisp HTML header and
      description layered above the filter. Tokens: six oklch state colours, radius 16,
      blur = radius × 0.5, filter margin = blur × 2, spring bounce 0.25 / 600ms.
- [x] Adopted the tokens, radius, spring, `color-mix` button grammar, blur header swap
      and state-reactive accents in our own CSS. The `sileo` npm package was installed
      briefly and removed at the user's request — style only, no toast runtime.
- [x] Replaced ink plates with Sileo-style translation cards (status badge/title,
      description, meta button, dashed connector) and removed sampled-pixel code.
- [x] Implemented `src/components/ui/GooSurface.tsx` with Sileo's exact filter chain
      (`feGaussianBlur` → alpha `feColorMatrix` → `feComposite atop`) and two Motion
      rects (pill + expanding body). Mounted behind toolbar cards (primary, options,
      pill, peek, status) and behind each translation card; HTML content stays crisp in a
      layer above the filter.
- [ ] Live review with the user's screenshots from `pnpm tauri dev`.
- [ ] Finish review, verdict and `DESIGN.md` after approval.

## Verification log

- Component split: `tsc --noEmit` ✅, `vite build` ✅.
- After Tailwind + shadcn CLI setup: `tsc --noEmit` ✅, `vite build` ✅.
- Final restyle + dependency cleanup: `tsc --noEmit` ✅, `vite build` ✅.
- Dev-server alias fix: `tsconfig.json` paths alone did not resolve `@/*` in Vite's dev
  import analysis. Added an explicit `resolve.alias` in `vite.config.ts`; verified a
  dev server on port 1422 returns HTTP 200 with no "Failed to resolve" errors for
  `PeekPanel`, `OptionsPanel`, `PrimaryPanel`, `Toolbar`, `main.tsx` and `index.css`.
  `tsc --noEmit` ✅, `vite build` ✅ after the fix.
- Ink Console build: `tsc --noEmit` ✅, `vite build` ✅.
- Live review pass 3 (user called pass 2 crooked/unfriendly): replaced the 48×104
  vertical tab entirely with a 210×40 horizontal pill at **every** edge. It now shows the
  language pair and status dot, has no decorative grip, and the whole pill is a keyboard
  accessible expand target instead of a tiny button. `PEEK_VERTICAL`/`PEEK_HORIZONTAL`
  collapsed into one `PEEK` shape. `tsc --noEmit` ✅, `vite build` ✅.
- Live review pass 1: removed the top accent rule (`island-surface::after`) at the
  user's request and shortened timings — Motion spring 600ms/bounce .25 → 280ms/bounce .12,
  CSS card/toast animations 600ms → 280ms, native window morph 200ms → 140ms,
  edge-snap debounce 180ms → 120ms. `tsc --noEmit` ✅, `vite build` ✅.
- `pnpm tauri dev` end-to-end is not possible in this headless Linux environment (live
  review is done from user-supplied screenshots).
- Activity status bar (frontend-only): shared `src/lib/activity.ts` derives one
  activity model (17 kinds: OCR/TR busy, both, warming/starting/cold, checking
  service, installing, selecting, live idle/busy, worker/local errors, ready)
  from `worker-status` + Toolbar/Overlay local state; `useBusyElapsed` ticks a
  live elapsed timer per phase and freezes a `last Xs` on completion. The top
  status bar shows a spinner (per-chip too), elapsed, an expandable second
  detail line (window grows `STATUS_DETAIL_EXTRA_HEIGHT` via `shapeFor`, 1.5s
  close hysteresis so live frames don't thrash), and an indeterminate hairline;
  pill/peek/overlay toast share the spinner + aria label. Verified in the
  `?mock=1` browser harness (screenshots): OCR-only, both-busy, pill, docked
  peek, live frame stats (`0.8s · 2 blocks`), worker error, ready-after
  (`last 1.9s`, window shrinks back 176→144). Native resize feel still needs
  `pnpm tauri dev`.

## Remaining / future work

- [ ] **Visual QA in the real app** on Windows (WebView2) and Linux (WebKitGTK):
      glass blur, goo filter and tooltip clipping all need a human eye.
- [ ] Decide whether to keep `Tooltip`/`toggle.tsx` generated by the CLI — currently
      generated but unused (icon buttons still use native `title`).
- [ ] Confirm Base UI popup/tooltip positioning inside the small toolbar window.
      Native `<select>` is kept for languages because in-window popups would be clipped
      by the 48px pill and 128px full window.
- [ ] Optional: full CSS-led Dynamic Island morph with a fixed transparent window,
      Motion `layout` animations and Tauri `setIgnoreCursorEvents()` click-through.
- [ ] Optional: staggered spring entrance for translation chips in the overlay
      (performance-sensitive during live translation).
