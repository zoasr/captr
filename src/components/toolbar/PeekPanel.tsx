import { motion, useReducedMotion } from "motion/react";
import { spring } from "@/lib/motion";
import { ExpandIcon } from "@/components/ui/Icons";

type Props = {
  source: string;
  target: string;
  live: boolean;
  onExpand: () => void;
};

/** Docked collapsed state: a readable, click-anywhere horizontal pill. */
export function PeekPanel({ source, target, live, onExpand }: Props) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: "blur(3px)" }}
      transition={reduce ? { duration: 0.08 } : spring}
      whileTap={{ scale: 0.97 }}
      role="button"
      tabIndex={0}
      title="Expand toolbar"
      aria-label="Expand toolbar"
      onClick={onExpand}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onExpand();
      }}
      className="island-surface peek-surface absolute inset-0 flex cursor-pointer items-center gap-2 px-2.5"
    >
      <span
        className={`size-2 shrink-0 rounded-full ${live ? "status-tick" : "bg-ready"}`}
        title={live ? "Live" : "Ready"}
      />
      <span className="min-w-0 truncate text-[11px] font-semibold text-island-ink">
        {source} → {target || "select"}
      </span>
      <span className="ml-auto flex size-7 shrink-0 items-center justify-center rounded-[9px] bg-white/[0.06] text-island-muted">
        <ExpandIcon />
      </span>
    </motion.div>
  );
}
