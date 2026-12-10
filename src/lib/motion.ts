import { useEffect, useState, type CSSProperties } from "react";
import { RAIL_THICKNESS, TAB_LENGTH, type Dock } from "./geometry";

/**
 * CSS-presence replacement for Motion's AnimatePresence on the toolbar:
 * `mounted` lags `open` by the exit transition so a closing panel can
 * animate out (closed = absence of `data-open`, styled with Tailwind
 * `data-open:` utilities below) instead of vanishing, and `entered`
 * lags mount by two frames so the
 * entering transition from that closed state actually runs.
 * Initial mount with `open=true` starts entered — no startup animation,
 * matching the old `AnimatePresence initial={false}`.
 * ponytail: fixed exitMs timer, not transitionend — panels are few and
 * the duration is a single token (--card-duration); revisit if per-panel
 * durations diverge.
 */
export function usePresence(open: boolean, exitMs = 280) {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      let frame2 = 0;
      const frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        cancelAnimationFrame(frame1);
        cancelAnimationFrame(frame2);
      };
    }
    setEntered(false);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setMounted(false), reduced ? 80 : exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs]);
  return { mounted, entered };
}

/**
 * Shared Tailwind state classes for presence panels. State is the
 * presence of the `data-open` attribute (see usePresence callers);
 * closed styles are the base classes, open styles are `data-open:…`.
 */
export const panelMotionClass =
  "motion-panel transition-[opacity,transform,filter,scale,clip-path,grid-template-rows,margin-top,margin-bottom] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms]";
export const panelOpenClass =
  "opacity-0 blur-[4px] pointer-events-none data-open:opacity-100 data-open:blur-none data-open:pointer-events-auto";

/**
 * Drag-blob preview of the docked landing shape while a dock preview is
 * active: merge over the blob's grip base style so it morphs (width/height/
 * left/top/border-radius transitioned in CSS) into the rail rect flush to
 * the previewed edge, centered along it — the size/position the panel will
 * occupy on release. Undefined edge = plain grip blob.
 */
export function dockPreviewBlobStyle(edge: Dock | undefined): CSSProperties | undefined {
  if (!edge || edge === "none") return undefined;
  const vertical = edge === "left" || edge === "right";
  const size = vertical
    ? { width: RAIL_THICKNESS, height: TAB_LENGTH }
    : { width: TAB_LENGTH, height: RAIL_THICKNESS };
  const along = `calc(50% - ${TAB_LENGTH / 2}px)`;
  const flush = `calc(100% - ${RAIL_THICKNESS}px)`;
  const pos: CSSProperties =
    edge === "right"
      ? { left: flush, top: along, borderRadius: "6px 0 0 6px" }
      : edge === "left"
        ? { left: 0, top: along, borderRadius: "0 6px 6px 0" }
        : edge === "top"
          ? { left: along, top: 0, borderRadius: "0 0 6px 6px" }
          : { left: along, top: flush, borderRadius: "6px 6px 0 0" };
  return { ...pos, ...size, animation: "none" };
}
