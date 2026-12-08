import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import type { Dock } from "@/lib/geometry";

type Props = {
  open: boolean;
  source: string;
  target: string;
  live: boolean;
  dock: Dock;
  onExpand: () => void;
  /** Docked tap-to-reveal (touch has no hover): shows the peek card
   *  without pinning it open like onExpand does. */
  onReveal?: () => void;
};

/** Flush corners on the screen edge; only the inward corners are rounded. */
const FLUSH_RADIUS: Partial<Record<Dock, string>> = {
  right: "6px 0 0 6px",
  left: "0 6px 6px 0",
  top: "0 0 6px 6px",
  bottom: "6px 6px 0 0",
};

/** Inward-pointing chevron per dock edge. */
const INWARD = {
  right: ChevronLeft,
  left: ChevronRight,
  top: ChevronDown,
  bottom: ChevronUp,
} as const;

/** Inward nudge for the chevron on hover, toward the opening direction. */
const CHEVRON_HOVER: Partial<Record<Dock, string>> = {
  right: "group-hover:-translate-x-0.5",
  left: "group-hover:translate-x-0.5",
  top: "group-hover:translate-y-0.5",
  bottom: "group-hover:-translate-y-0.5",
};

/** Resting dock: a short flush tab on the screen edge. Hover opens the card;
 *  pinning via click/keys is disabled while docked (hover is the control). */
export function PeekPanel({ open, source, target, dock, onExpand, onReveal }: Props) {
  const { mounted, entered } = usePresence(open);
  if (!mounted) return null;
  const expandDisabled = dock !== "none";
  const vertical = dock === "left" || dock === "right";
  const Chevron = INWARD[dock as keyof typeof INWARD] ?? ChevronRight;
  const Arrow = vertical ? ChevronDown : ChevronRight;

  return (
    <div
      data-open={entered ? true : undefined}
      role={expandDisabled ? undefined : "button"}
      tabIndex={expandDisabled ? undefined : 0}
      title={expandDisabled ? "Docked — hover or tap to open" : "Open toolbar"}
      aria-label={expandDisabled ? undefined : "Open toolbar"}
      aria-disabled={expandDisabled ? true : undefined}
      onClick={expandDisabled ? onReveal : onExpand}
      onKeyDown={
        expandDisabled
          ? undefined
          : (event) => {
              if (event.key === "Enter" || event.key === " ") onExpand();
            }
      }
      style={{ borderRadius: FLUSH_RADIUS[dock] }}
      className={cn(
        panelMotionClass,
        panelOpenClass,
        "scale-[0.96] data-open:scale-100 island-surface peek-surface group absolute inset-0 flex",
        vertical
          ? "flex-col items-center justify-center gap-1.5 px-1.5 py-3"
          : "flex-row items-center justify-center gap-1.5 px-2",
      )}
    >
      {/* Docked hover look: brighten the whole tab (under the content). */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-white/[0.07] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
      />
      <span className="min-w-0 max-w-full truncate text-[10px] font-semibold leading-snug tracking-[0.08em] text-island-ink">
        {source}
      </span>
      <Arrow
        size={10}
        strokeWidth={2.4}
        className="shrink-0 text-island-faint transition-colors duration-150 group-hover:text-island-ink"
        aria-hidden="true"
      />
      <span
        className={cn(
          "min-w-0 max-w-full truncate text-[10px] font-semibold leading-snug tracking-[0.08em]",
          target ? "text-island-ink" : "font-normal text-island-muted",
        )}
      >
        {target || "select"}
      </span>
      <span
        title={expandDisabled ? "Hover or tap to open" : "Open panel"}
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center text-island-muted opacity-60 transition-[opacity,translate] duration-150 group-hover:opacity-100",
          CHEVRON_HOVER[dock],
        )}
      >
        <Chevron size={14} strokeWidth={2.2} />
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "status-tick absolute transition-shadow duration-150 group-hover:shadow-[0_0_10px_var(--panel-accent)]",
          vertical
            ? cn("inset-y-2.5 w-0.5", dock === "left" ? "left-0" : "right-0")
            : cn("inset-x-2.5 h-0.5", dock === "top" ? "top-0" : "bottom-0"),
        )}
      />
    </div>
  );
}
