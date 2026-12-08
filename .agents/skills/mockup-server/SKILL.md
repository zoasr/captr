---
name: mockup-server
description: Test Captr frontend looks and behaviours in a browser without launching Tauri, by running Vite on a spare port with a temporary, gated Tauri IPC mock (?mock=1) and driving the real UI via browser screenshots/DOM-evaluate assertions. Use when asked to test, see, screenshot, or verify toolbar/panel looks, hover/collapsed/dragged/docked states, toasts, or dropdowns in the browser; or when `pnpm dev` alone fails because Tauri `invoke` calls have no backend. Native window drag/feel still needs `pnpm tauri dev`.
---

# Mockup Server (browser testing without Tauri)

`pnpm dev` is Vite-only: every Tauri `invoke` fails there. This skill adds a
**temporary** in-page IPC mock so the real frontend runs in a browser tab,
with simulated window geometry — enough to screenshot layouts, overlaps,
and state-machine behaviour (hover peek, collapse/expand, grip-drag blob,
dock preview/snap, toasts, dropdowns). It is a test harness, not app code:
**never commit it** (cleanup checklist at the bottom).

## 1. Load the browser skill first

Browser calls (`tools.browser.*`) only work inside `execute`. Load the
`browser` skill before your first browser tool call, then
`search({ namespace: "browser", query: "navigate snapshot evaluate screenshot" })`
for exact signatures. Always pass an explicit `tabID` from `tabs.list`/`tabs.open`.

## 2. Add the temporary mock

Create `src/devTauriMock.ts` with the template below, and wire it in
`src/main.tsx` **before** `createRoot` (effects run at render):

```ts
import { installDevTauriMock } from "./devTauriMock";
installDevTauriMock(); // no-op unless ?mock=1 and no real Tauri internals
```

`src/devTauriMock.ts` (complete template):

```ts
/* TEMP dev-only Tauri mock for browser testing (?mock=1). Removed after testing. */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { DEFAULT_TRANSLATION_CONFIG } from "./constants";

const monitor = {
  name: "mock",
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 800, height: 500 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 800, height: 500 } },
};

export function installDevTauriMock() {
  if (!new URLSearchParams(window.location.search).has("mock")) return;
  const geom = { x: 120, y: 80, width: 340, height: 144 };
  // Per-label geometry (hint window resizing must not move the main one).
  const geomByLabel = new Map<string, typeof geom>([
    ["main", geom],
    ["dockhint", { x: 0, y: 0, width: 100, height: 100 }],
    ["overlay", { x: 0, y: 0, width: 100, height: 100 }],
  ]);
  const geomFor = (label?: string) => geomByLabel.get(label ?? "main") ?? geom;
  const w = window as unknown as Record<string, unknown>;
  const emits: unknown[] = [];
  w.__mockGeom = geom;
  w.__mockEmits = emits;

  // Simulate the OS window size: html box = mock inner size, margin 0.
  // (margin:auto breaks Base UI popup alignment by the centering offset.)
  const applyViewport = () => {
    const root = document.documentElement;
    root.style.width = `${geom.width}px`;
    root.style.height = `${geom.height}px`;
    root.style.overflow = "hidden";
    root.style.margin = "0";
  };
  w.__mockViewport = applyViewport;
  w.__mockEmit = (event: string, payload: unknown) => void emit(event, payload);
  w.__mockMove = (x: number, y: number) => {
    geom.x = x;
    geom.y = y;
    applyViewport();
    void emit("tauri://move", { x, y });
  };

  mockWindows("main");
  // Custom event registry (official mockIPC doesn't support emit_to):
  const listeners = new Map<string, number[]>();
  const runCb = (id: number, data: unknown) =>
    (window.__TAURI_INTERNALS__ as unknown as { runCallback: (i: number, d: unknown) => void }).runCallback(id, data);
  mockIPC(
    (cmd: string, args: any) => {
      if (cmd === "plugin:event|listen") {
        const arr = listeners.get(args.event) ?? [];
        arr.push(args.handler);
        listeners.set(args.event, arr);
        return args.handler;
      }
      if (cmd === "plugin:event|emit") {
        for (const id of [...(listeners.get(args.event) ?? [])]) runCb(id, { ...args, id });
        return undefined;
      }
      if (cmd === "plugin:event|unlisten") {
        const arr = listeners.get(args.event) ?? [];
        const i = arr.indexOf(args.eventId);
        if (i >= 0) arr.splice(i, 1);
        return undefined;
      }
      if (cmd === "plugin:event|emit_to") {
        emits.push({ event: args?.event, payload: args?.payload, target: args?.target });
        return undefined;
      }
      switch (cmd) {
        case "load_settings":
          return {
            sourceLanguage: "en",
            targetLanguage: "de",
            liveMode: true,
            dock: "none",
            shortcut: "ctrl+shift+KeyT",
            translationConfig: DEFAULT_TRANSLATION_CONFIG,
          };
        case "list_translation_packages":
          return [{ sourceLanguage: "en", targetLanguage: "de" }];
        case "get_session":
          return null;
        case "set_capture_shortcut":
          return args?.shortcut;
        case "install_translation_package":
          return "Installed (mock)";
        case "plugin:window|current_monitor":
        case "plugin:window|primary_monitor":
          return monitor;
        case "plugin:window|inner_size":
        case "plugin:window|outer_size": {
          const g = geomFor(args?.label);
          return { width: g.width, height: g.height };
        }
        case "plugin:window|inner_position":
        case "plugin:window|outer_position": {
          const g = geomFor(args?.label);
          return { x: g.x, y: g.y };
        }
        case "plugin:window|scale_factor":
          return 1;
        case "plugin:window|set_size": {
          // Args arrive as a Size wrapper instance (.size -> PhysicalSize);
          // serialized JSON shows {Physical:{width,height}}.
          const raw = args.value?.size ?? args.value;
          const v = raw?.Physical ?? raw;
          const g = geomFor(args?.label);
          g.width = v.width;
          g.height = v.height;
          if (g === geom) applyViewport();
          return undefined;
        }
        case "plugin:window|set_position": {
          const raw = args.value?.position ?? args.value?.size ?? args.value;
          const v = raw?.Physical ?? raw;
          const g = geomFor(args?.label);
          g.x = v.x;
          g.y = v.y;
          if (g === geom) {
            applyViewport();
            void emit("tauri://move", { x: g.x, y: g.y });
          }
          return undefined;
        }
        case "plugin:window|get_all_windows":
          return ["main", "overlay", "dockhint"];
        default:
          return undefined; // prepare/save_settings/start_selection/… resolve fine
      }
    },
    { shouldMockEvents: false },
  );
  applyViewport();
}
```

Mock design notes (each learned the hard way):

- **Per-label geometry is mandatory.** The dock-hint effect calls
  `setSize(monitor)` on the *dockhint* window; a single shared geometry
  makes the main window read as monitor-sized at (0,0) — every edge
  previewing at once. Key all size/position state by `args.label`.
- **Unwrap `Size`/`Position` wrappers.** `set_size` args are a `Size`
  instance (`.size` → `PhysicalSize` with plain `.width/.height`);
  reading `args.value.width` yields `undefined` and poisons geometry to
  NaN (JSON shows `{"Physical":{"width":null}}`).
- **`emit_to` is unsupported** by official `mockIPC` even with
  `shouldMockEvents` — handle `plugin:event|*` yourself (template above)
  so `emitTo("dockhint", "dock-hint", …)` payloads land in `__mockEmits`.
- **Viewport = window.** `applyViewport` sizes `<html>` to the simulated
  inner size with `margin: 0`. `margin: 0 auto` shifts everything by the
  centering offset and breaks Base UI popup alignment — a mock artifact,
  not an app bug. Keep margin 0.
- **800×500 mock monitor, scaleFactor 1** fits a browser tab; rail
  thickness etc. derive from it via the real `shapeFor` code.

## 3. Run the server on a spare port

Port 1420 (strict) is usually held by a running `pnpm tauri dev` — don't
kill it. Start your own Vite on a free port in the background:

```
pnpm exec vite --port 1422 --strictPort
```

First load is slow (Vite dependency optimizer, ~10–25s, page reloads
itself once). Wait 3s+, and if the tab is blank/errored, `reload` once
and wait again before concluding anything.

## 4. Drive it from the browser tools

Open `http://localhost:<port>/?mock=1`, then use `evaluate` for mechanics
screenshots alone can't prove. Recipes that work against this codebase:

- **States:** full panel is default. Options: click
  `button[aria-label="Translation options"]`. Collapse:
  `button[aria-label="Collapse panel"]` → pill; expand:
  `button[aria-label="Expand panel"]`.
- **Grip drag / blob:** a press must start on `[data-drag-handle]`:
  ```js
  const grip = document.querySelector('[data-drag-handle]');
  grip.dispatchEvent(new PointerEvent('pointerover', {bubbles:true, clientX:28, clientY:22}));
  grip.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true, clientX:28, clientY:22}));
  ```
  The `pointerover` first matters: React synthesizes `pointerenter` from
  it, setting the hover ref the drag-end detector relies on. Hold still
  >400ms to prove pause-hold doesn't end the drag (blob stays).
  Move the *window* with `window.__mockMove(x, y)` (fires `tauri://move`),
  move the *cursor* with
  `window.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX, clientY}))`.
  End with `window.dispatchEvent(new PointerEvent('pointerup', {bubbles:true}))`.
- **Dock:** move the mock window flush to an edge (monitor − size), release;
  assert `__mockGeom` is flush and along-edge position preserved
  (e.g. right dock: `x = 800 − railWidth`, center unchanged).
- **Dock preview:** while dragging near an edge, read the last
  `dock-hint` payload from `__mockEmits` — normalized rects must sit flush
  on the screen edge (right: `x + w ≈ 1`); in-window bars hide during drag.
- **Hover peek:** dispatch `pointerover` on `.peek-surface`; full panel
  appears flush at the edge. Leave via `pointerout` on the root with
  `relatedTarget: document.body`; retract lands after `PEEK_LEAVE_MS`.
- **Toasts:** `window.__mockEmit('live-error', 'msg')`; measure toast vs
  status-slip rects for overlap (slip ends 138, toast starts 142 in FULL).
- **Dropdowns:** click a select trigger; assert popup rect aligns with the
  trigger (`popup.x === trigger.x`) and `popup.bottom < window height`
  (the window grows by `DROPDOWN_EXTRA_HEIGHT` in `shapeFor`).
- **Overlap assertions:** generally, compare `getBoundingClientRect()` of
  the suspects (primary / options / slip / toasts / popup) in each state,
  and check `getComputedStyle(el).position` for panels — unlayered CSS in
  `island.css` (e.g. `.island-surface { position: relative }`) beats
  Tailwind's layered utilities, which has silently broken `absolute`
  panels before.
- Screenshot each state (`tools.browser.screenshot`) and read computed
  styles for animation state (e.g. blob `border-radius` mid-morph,
  `data-dragging` attribute) — screenshots at rest don't prove motion.

## 5. Cleanup (same session, always)

1. Delete `src/devTauriMock.ts`; revert the `main.tsx` import/install lines.
2. Close every tab you opened (`tabs.close`).
3. Stop only *your* Vite: find its listener
   (`Get-NetTCPConnection -LocalPort <port>`) and kill that PID tree —
   never the 1420 `tauri dev` owner.
4. `pnpm build` to confirm no mock references remain.

## Pitfalls

- Blank first load ≠ broken mock: Vite's optimizer reloads the page once;
  wait and reload before debugging.
- `ERR_CONNECTION_REFUSED` on 1420 = that server died/was never yours;
  just use your spare port.
- NaN sizes (`{"width":null}` in logs) mean the Size/Position wrapper
  wasn't unwrapped; `undefined` geometry fields disappear from JSON
  entirely — check `Object.keys(__mockGeom)`.
- Synthetic `.click()` works on Base UI buttons/selects; synthetic
  `pointerdown` needs `bubbles: true` to reach React's root listener.
- This harness cannot prove native feel (real window drag, OS snapping,
  backdrop blur over real content). Finish with a `pnpm tauri dev`
  feel-check and say so.
