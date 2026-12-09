# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Bilingual and localization professionals who need precise, high-density translated text in context. They work over foreign-language screen content and judge wording against the source, so accuracy and readability under real viewing conditions matter more than decoration.

## Product Purpose

Captr translates text on a Windows desktop screen in place. The user picks a region with a floating toolbar; PaddleOCR and Argos Translate recognize and translate it locally; the result is drawn back over the source on a transparent, click-through overlay. Success is reading the translation without leaving the current application, losing the surrounding context, or waiting on a network service.

## Positioning

Offline, in-place translation over any application window: the surrounding screen stays visible and interactive while translated text lands on the original text boxes. No cloud service, account, or browser tab is part of the workflow.

## Operating Context

Windows-first Tauri 2 desktop app with a React/Vite frontend. The floating toolbar supports Live and One-shot modes, docks to screen edges, and hides to the tray; Esc cancels a selection. Capture is primary-monitor only. Selection rectangles and OCR polygons are physical pixels of the captured frame and map to the overlay through the monitor DPI scale. Language codes are app-specific and shared across the TypeScript types, Rust structs, and Python workers.

## Capabilities and Constraints

- Name: Captr (confirmed by the user).
- Offline-first: no network dependency; translation packages are installed deliberately while online, never auto-downloaded.
- Primary-monitor capture only; no global shortcut, continuous monitoring, or multi-monitor support.
- The overlay must stay click-through and keep occlusion minimal; nothing outside the selected region may be covered.
- Translations must remain aligned to their source OCR boxes across DPI scales, including when boxes overlap (current code pushes later boxes below earlier ones).
- Live mode must refresh in place without flicker; One-shot freezes the captured region behind the translation.
- Language codes must be added in both `src/constants.ts` (`LANGUAGES`) and `model_key` in `src-tauri/src/ocr/engine.rs`.
- Generated directories (`src-tauri/gen/`, `src-tauri/target/`, `dist/`) are not edited.

## Brand Commitments

Captr is the confirmed product name. No logo, typeface, voice guide, or other brand asset is confirmed.

## Evidence on Hand

`README.md`, `AGENTS.md`, `docs/IMPLEMENTATION_PLAN.md`, and `docs/DEVELOPMENT_STATUS.md` document the workflow and milestones. The working interface lives in `src/App.tsx` and `src/styles.css` (floating toolbar, selection stage, one-shot and live translation chips, toast). No logo, brand asset, DESIGN.md, or product imagery exists yet; none may be invented as real.

## Product Principles

- Put the translation where the source text was; never move reading into a separate panel.
- Keep the source screen visible and interactive: overlay ink only where it earns its place.
- Precision over spectacle: dense text, exact geometry, and predictable states beat decorative UI.
- Work fully offline, with deliberate model/package installation.
- Respect the user's context: a translation session is temporary and dismissible.

## Accessibility & Inclusion

Translations must hold contrast on any background, including white, black, photos, and video. Multi-script fonts are required (Japanese, Chinese, Korean, Arabic, Latin). The interface already respects `prefers-reduced-motion`; that behavior is preserved.
