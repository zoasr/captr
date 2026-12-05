import { motion, useReducedMotion } from "motion/react";
import type { WorkerStatus } from "@/types";
import { GooSurface } from "@/components/ui/GooSurface";
import { StatusChip } from "@/components/ui/StatusChip";

type Props = { live: boolean; status: WorkerStatus | null };

export function StatusPanel({ live, status }: Props) {
  const reduce = useReducedMotion();
  return (
    <div className="goo-backed absolute -bottom-10 left-1/2 z-0 flex h-9.5 w-[calc(100%-56px)] -translate-x-1/2 items-center justify-between gap-2.5 px-3">
      <GooSurface headerHeight={38} expanded={false} />
      <span
        className={`inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase ${live ? "text-brand" : "text-island-muted"}`}
      >
        <motion.span
          animate={
            reduce
              ? { opacity: live ? 1 : 0.5 }
              : live
                ? { scale: [1, 0.7, 1], opacity: [1, 0.5, 1] }
                : { scale: 1, opacity: 0.6 }
          }
          transition={live && !reduce ? { repeat: Infinity, duration: 1.1 } : { duration: 0.2 }}
          className={`size-1.5 rounded-full ${live ? "status-tick" : "bg-island-faint"}`}
        />
        {live ? "Live" : "Standby"}
      </span>
      <span className="h-3 w-px shrink-0 bg-white/10" aria-hidden="true" />
      {status ? (
        <span className="inline-flex items-center gap-1">
          <StatusChip label="OCR" state={status.ocr} />
          <StatusChip label="TR" state={status.translation} />
        </span>
      ) : (
        <span className="island-shimmer rounded-full bg-white/5 px-2 py-1 text-[10px] text-island-muted">
          Warming up…
        </span>
      )}
    </div>
  );
}
