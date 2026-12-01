import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import { ExpandIcon } from "@/components/ui/Icons";
import type { Dock } from "@/lib/geometry";

type Props = {
  source: string;
  target: string;
  live: boolean;
  dock: Dock;
  onExpand: () => void;
};

/** Resting dock: a slim rail pinned to the screen edge. Hover opens the card. */
export function PeekPanel({ source, target, live, dock, onExpand }: Props) {
  const reduce = useReducedMotion();
  const vertical = dock === "left" || dock === "right";
  const flip = dock === "left";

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
      style={vertical ? { writingMode: "vertical-rl" } : undefined}
      className={cn(
        "island-surface peek-surface absolute inset-0 flex cursor-grab touch-none active:cursor-grabbing",
        vertical
          ? cn("flex-row items-center justify-center gap-2 py-4", flip && "flex-row-reverse")
          : "flex-row items-center justify-center gap-2 px-4",
      )}
    >
      <span
        className={cn("size-2 shrink-0 rounded-full", live ? "status-tick" : "bg-ready")}
        title={live ? "Live" : "Ready"}
      />
      <span className="min-h-0 max-h-full min-w-0 truncate text-[10px] font-semibold tracking-[0.08em] text-island-ink">
        {source} → {target || "select"}
      </span>
      <span
        data-tauri-drag-region="false"
        title="Open panel"
        className="flex size-6 shrink-0 items-center justify-center rounded-[8px] bg-white/[0.06] text-island-muted"
      >
        <ExpandIcon />
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "status-tick absolute",
          vertical
            ? cn("inset-y-2 w-0.5", flip ? "right-0" : "left-0")
            : cn("inset-x-2 h-0.5", dock === "top" ? "bottom-0" : "top-0"),
        )}
      />
    </motion.div>
  );
}
