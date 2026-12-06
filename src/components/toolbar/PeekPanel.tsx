import { motion, useReducedMotion } from "motion/react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import type { Dock } from "@/lib/geometry";

type Props = {
  source: string;
  target: string;
  live: boolean;
  dock: Dock;
  onExpand: () => void;
};

/** Flush corners on the screen edge; only the inward corners are rounded. */
const FLUSH_RADIUS: Partial<Record<Dock, string>> = {
  right: "12px 0 0 12px",
  left: "0 12px 12px 0",
  top: "0 0 12px 12px",
  bottom: "12px 12px 0 0",
};

/** Inward-pointing chevron per dock edge. */
const INWARD = {
  right: ChevronLeft,
  left: ChevronRight,
  top: ChevronDown,
  bottom: ChevronUp,
} as const;

/** Resting dock: a short flush tab on the screen edge. Hover opens the card. */
export function PeekPanel({ source, target, dock, onExpand }: Props) {
  const reduce = useReducedMotion();
  const vertical = dock === "left" || dock === "right";
  const Chevron = INWARD[dock as keyof typeof INWARD] ?? ChevronRight;
  const Arrow = vertical ? ChevronDown : ChevronRight;

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      transition={reduce ? { duration: 0.08 } : spring}
      whileTap={{ scale: 0.98 }}
      role="button"
      tabIndex={0}
      title="Open toolbar"
      aria-label="Open toolbar"
      onClick={onExpand}
      data-tauri-drag-region="deep"
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onExpand();
      }}
      style={{ borderRadius: FLUSH_RADIUS[dock] }}
      className={cn(
        "island-surface peek-surface group absolute inset-0 flex cursor-grab touch-none active:cursor-grabbing",
        vertical
          ? "flex-col items-center justify-center gap-1.5 px-1.5 py-3"
          : "flex-row items-center justify-center gap-1.5 px-2",
      )}
    >
      <span className="min-w-0 max-w-full truncate text-[10px] font-semibold leading-snug tracking-[0.08em] text-island-ink">
        {source}
      </span>
      <Arrow size={10} strokeWidth={2.4} className="shrink-0 text-island-faint" aria-hidden="true" />
      <span
        className={cn(
          "min-w-0 max-w-full truncate text-[10px] font-semibold leading-snug tracking-[0.08em]",
          target ? "text-island-ink" : "font-normal text-island-muted",
        )}
      >
        {target || "select"}
      </span>
      <span
        data-tauri-drag-region="false"
        title="Open panel"
        aria-hidden="true"
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-island-muted opacity-60 transition-opacity group-hover:opacity-100"
      >
        <Chevron size={14} strokeWidth={2.2} />
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "status-tick absolute",
          vertical
            ? cn("inset-y-2.5 w-0.5", dock === "left" ? "left-0" : "right-0")
            : cn("inset-x-2.5 h-0.5", dock === "top" ? "top-0" : "bottom-0"),
        )}
      />
    </motion.div>
  );
}
