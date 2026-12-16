import { LoaderCircle } from "lucide-react";
import type { WorkerStatus } from "@/types";
import { formatDuration, type Activity } from "@/lib/activity";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { StatusChip } from "@/components/ui/StatusChip";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  live: boolean;
  status: WorkerStatus | null;
  activity: Activity;
  /** Second detail line visible (window already grown by this much). */
  detailOpen: boolean;
  elapsedMs: number | null;
  lastMs: number | null;
};

/** Fuse detail lines into at most two rows so the grown window height is fixed. */
function fuseLines(lines: string[]): string[] {
  if (lines.length <= 2) return lines;
  return [lines[0], lines.slice(1).join(" · ")];
}

export function StatusPanel({ open, live, status, activity, detailOpen, elapsedMs, lastMs }: Props) {
  const { mounted, entered } = usePresence(open);
  const lines = fuseLines(activity.detailLines);
  const showLast = !activity.busy && lastMs != null && activity.kind === "ready";
  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      role="status"
      aria-live="polite"
      aria-busy={activity.busy || undefined}
      aria-label={activity.ariaLabel}
      className={cn(
        panelMotionClass,
        panelOpenClass,
        "-translate-y-1.5 data-open:translate-y-0 block-backed relative flex w-full shrink-0 flex-col justify-center gap-[3px] px-3",
        detailOpen ? "py-[7px]" : "h-9.5",
      )}
    >
      <BlockSurface />
      <div className="flex h-[18px] items-center justify-between gap-1.5">
        <span
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 text-[10px] font-semibold",
            activity.spinner || activity.kind === "ready" || activity.tone !== "warming"
              ? ""
              : "text-island-muted",
          )}
          style={
            activity.spinner || activity.tone === "ready" || activity.tone === "error" || activity.tone === "live" || activity.tone === "install"
              ? { color: "var(--panel-accent)" }
              : undefined
          }
        >
          {activity.spinner ? (
            <LoaderCircle
              className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full transition-opacity duration-200 ease-[var(--ease-out)]",
                live && activity.kind === "live-idle"
                  ? "live-dot animate-[live-pulse_1.1s_ease-in-out_infinite] motion-reduce:animate-none"
                  : activity.tone === "error"
                    ? "bg-[var(--state-error)]"
                    : activity.tone === "ready"
                      ? "bg-ready"
                      : "bg-island-faint opacity-60",
              )}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{activity.label}</span>
        </span>

        {elapsedMs != null ? (
          <span className="shrink-0 text-[10px] font-medium text-island-muted tabular-nums" aria-label={`elapsed ${formatDuration(elapsedMs)}`}>
            {formatDuration(elapsedMs)}
          </span>
        ) : showLast ? (
          <span className="shrink-0 text-[10px] text-island-faint tabular-nums" title="Last completed operation">
            last {formatDuration(lastMs)}
          </span>
        ) : null}

        {status ? (
          <span className="inline-flex shrink-0 items-center gap-1">
            <StatusChip label="OCR" state={status.ocr} />
            <StatusChip label="TR" state={status.translation} />
          </span>
        ) : (
          <span className="island-shimmer inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2 py-1 text-[10px] text-island-muted">
            <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Connecting…
          </span>
        )}
      </div>

      {detailOpen && lines.length > 0 && (
        <div className="status-detail min-h-[34px] border-t border-white/[0.06] pt-[5px]" aria-hidden="true">
          {lines.map((line, i) => (
            <p key={i} className="truncate text-[10px] leading-[14px] text-island-muted">
              {line}
            </p>
          ))}
        </div>
      )}

      {activity.spinner && (
        <span
          aria-hidden="true"
          className="absolute right-3 bottom-0 left-3 h-[2px] overflow-hidden rounded-full"
        >
          <span className="install-indeterminate block h-full w-1/3 rounded-full bg-[var(--panel-accent)]" />
        </span>
      )}
    </div>
  );
}
