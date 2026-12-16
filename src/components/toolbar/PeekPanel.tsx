import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import { RAIL_THICKNESS, TAB_LENGTH, type Dock } from "@/lib/geometry";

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
  /** Worker/local activity: spinner replaces the chevron while busy. */
  busy?: boolean;
  activityLabel?: string;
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

/** Inward nudge for the chevron on hover, toward the opening direction (pointer-fine only). */
const CHEVRON_HOVER: Partial<Record<Dock, string>> = {
  right: "[@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-x-0.5",
  left: "[@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5",
  top: "[@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-y-0.5",
  bottom: "[@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5",
};

/** Resting dock: a sleek edge-flush status notch on the screen edge. Hover
 *  slides the command bar out; tapping reveals on touch devices. */
export function PeekPanel({ open, source, target, live, dock, onExpand, onReveal, busy, activityLabel }: Props) {
  const { mounted, entered } = usePresence(open);
  if (!mounted) return null;
  const expandDisabled = dock !== "none";
  const vertical = dock === "left" || dock === "right";
  const Chevron = INWARD[dock as keyof typeof INWARD] ?? ChevronRight;
  const pairLabel = `${source} → ${target || "select"}`;
  const tooltip = activityLabel
    ? `${pairLabel} · ${activityLabel} · ${expandDisabled ? "Hover to open" : "Open toolbar"}`
    : `${pairLabel} · ${expandDisabled ? "Hover to open" : "Open toolbar"}`;

  return (
    <div
      data-open={entered ? true : undefined}
      role="button"
      tabIndex={0}
      title={tooltip}
      aria-label={tooltip}
      onPointerEnter={() => onReveal?.()}
      onPointerMove={() => onReveal?.()}
      onClick={onExpand}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onExpand();
      }}
      style={{
        borderRadius: FLUSH_RADIUS[dock],
        ...(dock !== "none"
          ? vertical
            ? { width: RAIL_THICKNESS, height: TAB_LENGTH }
            : { width: TAB_LENGTH, height: RAIL_THICKNESS }
          : {}),
      }}
      className={cn(
        panelMotionClass,
        panelOpenClass,
        "scale-[0.96] data-open:scale-100 island-surface peek-surface group absolute flex items-center justify-center",
        dock === "none" && "inset-0",
        dock === "right" && "right-0 top-1/2 -translate-y-1/2",
        dock === "left" && "left-0 top-1/2 -translate-y-1/2",
        dock === "top" && "top-0 left-1/2 -translate-x-1/2",
        dock === "bottom" && "bottom-0 left-1/2 -translate-x-1/2",
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-white/[0.07] opacity-0 transition-opacity duration-150 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100"
      />
      {busy ? (
        <span role="status" aria-label={activityLabel} className="relative z-10 flex size-3.5 shrink-0 items-center justify-center text-[var(--panel-accent)]">
          <LoaderCircle className="size-2.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "relative z-10 flex size-3.5 shrink-0 items-center justify-center text-island-muted opacity-70 transition-[opacity,translate] duration-150 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100",
            CHEVRON_HOVER[dock],
          )}
        >
          <Chevron size={11} strokeWidth={2.4} />
        </span>
      )}
      <span
        aria-hidden="true"
        className={cn(
          "status-tick absolute rounded-full transition-shadow duration-150 [@media(hover:hover)_and_(pointer:fine)]:group-hover:shadow-[0_0_10px_var(--panel-accent)]",
          live && "live-dot animate-[live-pulse_1.1s_ease-in-out_infinite] motion-reduce:animate-none",
          vertical
            ? cn("inset-y-2 w-[2.5px]", dock === "left" ? "left-0.5" : "right-0.5")
            : cn("inset-x-2 h-[2.5px]", dock === "top" ? "top-0.5" : "bottom-0.5"),
        )}
      />
    </div>
  );
}
