import { useEffect, useState } from "react";
import { PANEL_EXIT_MS, type Dock } from "./geometry";

/**
 * CSS-presence replacement for Motion's AnimatePresence on the toolbar:
 * `mounted` lags `open` by the exit transition so a closing panel can
 * animate out (closed = absence of `data-open`, styled with Tailwind
 * `data-open:` utilities below) instead of vanishing, and `entered`
 * lags mount by two frames so the
 * entering transition from that closed state actually runs.
 * Initial mount with `open=true` starts entered — no startup animation,
 * matching the old `AnimatePresence initial={false}`.
 */
export function usePresence(open: boolean, exitMs = PANEL_EXIT_MS) {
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
 * GPU-only properties (opacity, transform/scale/translate) — no layout or blur.
 */
export const panelMotionClass =
  "motion-panel transition-[opacity,transform,scale,translate] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms]";
export const panelOpenClass =
  "opacity-0 pointer-events-none data-open:opacity-100 data-open:pointer-events-auto";

/** Edge bar classes for the approached dock side while dragging. */
export const DOCK_EDGE_GLOW: Partial<Record<Exclude<Dock, "none">, string>> = {
  right: "inset-y-1.5 right-0 w-[2.5px] rounded-l-full",
  left: "inset-y-1.5 left-0 w-[2.5px] rounded-r-full",
  top: "inset-x-1.5 top-0 h-[2.5px] rounded-b-full",
  bottom: "inset-x-1.5 bottom-0 h-[2.5px] rounded-t-full",
};
