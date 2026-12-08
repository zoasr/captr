import { useEffect, useState } from "react";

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
  "motion-panel transition-[opacity,transform,filter,scale] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms]";
export const panelOpenClass =
  "opacity-0 blur-[4px] pointer-events-none data-open:opacity-100 data-open:blur-none data-open:pointer-events-auto";
