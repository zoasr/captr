import type { WorkerStatus } from "@/types";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { StatusChip } from "@/components/ui/StatusChip";

type Props = { live: boolean; status: WorkerStatus | null };

export function StatusPanel({ live, status }: Props) {
  return (
    <div className="block-backed absolute top-[100px] left-1/2 z-0 flex h-9.5 w-[calc(100%-56px)] -translate-x-1/2 items-center justify-between gap-2.5 px-3 transition-[opacity] duration-200">
      <BlockSurface />
      <span
        className={`inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase ${live ? "text-brand" : "text-island-muted"}`}
      >
        <span
          className={`size-1.5 rounded-full transition-opacity duration-200 ease-[var(--ease-out)] ${
            live
              ? "live-dot animate-[live-pulse_1.1s_ease-in-out_infinite] bg-[var(--panel-accent)]"
              : "bg-island-faint opacity-60"
          }`}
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
