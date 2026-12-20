import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowDownToLine, CircleCheck, CircleX, LoaderCircle, RotateCw, X } from "lucide-react";
import type { InstallProgress, UpdateInfo, UpdateProgress } from "@/types";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { Button } from "@/components/ui/button";

type Tone = "error" | "success";

function ToastItem({
  open,
  tone,
  message,
  onDismiss,
  autoDismissMs,
}: {
  open: boolean;
  tone: Tone;
  message: string;
  onDismiss: () => void;
  autoDismissMs?: number;
}) {
  const { mounted, entered } = usePresence(open);
  // Keep showing the last message through the exit transition; the parent
  // clears the string the moment `open` flips (AnimatePresence used to
  // snapshot the exiting clone for us).
  const lastMessage = useRef(message);
  if (message) lastMessage.current = message;

  useEffect(() => {
    if (!open || !autoDismissMs) return;
    const timer = window.setTimeout(onDismiss, autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [open, autoDismissMs, onDismiss]);

  if (!mounted) return null;
  const Icon = tone === "error" ? CircleX : CircleCheck;
  return (
    <div
      data-open={entered ? true : undefined}
      role={tone === "error" ? "alert" : "status"}
      className={`${panelMotionClass} ${panelOpenClass} translate-y-2 scale-[0.96] data-open:translate-y-0 data-open:scale-100 relative overflow-hidden rounded-[6px]`}
    >
      <BlockSurface />
      <span
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            tone === "error"
              ? "color-mix(in oklch, var(--state-error) 14%, transparent)"
              : "color-mix(in oklch, var(--state-success) 12%, transparent)",
        }}
      />
      <div className="relative z-10 flex items-start gap-2 px-2.5 py-2">
        <Icon
          className="mt-px size-3.5 shrink-0"
          style={{ color: tone === "error" ? "var(--state-error)" : "var(--state-success)" }}
          aria-hidden="true"
        />
        <span className="line-clamp-3 min-w-0 flex-1 text-[10px] leading-snug break-words text-island-ink">
          {message || lastMessage.current}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5 shrink-0 text-island-faint outline-none hover:text-island-ink focus-visible:ring-2 focus-visible:ring-brand/60"
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          <X className="size-3" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** One-line install status, e.g. "Downloading 12.3 / 98.4 MB (13%)". */
export function installProgressLabel(p: InstallProgress): string {
	const pair = `${p.sourceLanguage} → ${p.targetLanguage}`;
	if (p.stage === "index") return `Fetching package index for ${pair}…`;
	if (p.stage === "extracting") return `Extracting ${pair}…`;
	const detail = p.totalBytes
		? `${mb(p.downloadedBytes)} / ${mb(p.totalBytes)}${p.percent != null ? ` (${p.percent}%)` : ""}`
		: `${mb(p.downloadedBytes)} downloaded`;
	return `Downloading ${pair} · ${detail}`;
}

function ProgressItem({ progress }: { progress: InstallProgress }) {
	const label = installProgressLabel(progress);
	return (
		<div
			role="status"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={progress.percent ?? undefined}
			className="relative overflow-hidden rounded-[6px]"
		>
			<BlockSurface />
			<div className="relative z-10 flex flex-col gap-1.5 px-2.5 py-2">
				<div className="flex items-center gap-2">
					<LoaderCircle className="size-3.5 shrink-0 animate-spin text-island-muted" aria-hidden="true" />
					<span className="min-w-0 flex-1 truncate text-[10px] leading-snug text-island-ink">{label}</span>
					{progress.percent != null && (
						<span className="shrink-0 text-[10px] font-medium text-island-muted tabular-nums">{progress.percent}%</span>
					)}
				</div>
				<div className="h-1 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent ?? undefined}>
					{progress.percent != null ? (
						<div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress.percent}%`, background: "var(--panel-accent)" }} />
					) : (
						<div className="install-indeterminate h-full w-1/3 rounded-full" style={{ background: "var(--panel-accent)" }} />
					)}
				</div>
			</div>
		</div>
	);
}

/**
 * Update prompt card: available -> installing (progress bar) -> installed
 * (restart prompt). Uses the same presence motion as ToastItem, so it
 * slides/scales in and out instead of popping; the bar animates width.
 */
function UpdateItem({
  info,
  progress,
  installed,
  onInstall,
  onRestart,
  onDismiss,
}: {
  info: UpdateInfo | null;
  progress: UpdateProgress | null;
  installed: boolean;
  onInstall: () => void;
  onRestart: () => void;
  onDismiss: () => void;
}) {
  const open = Boolean(info) || installed;
  const { mounted, entered } = usePresence(open);
  const lastInfo = useRef<UpdateInfo | null>(info);
  if (info) lastInfo.current = info;
  if (!mounted) return null;
  const shown = info ?? lastInfo.current;
  const installing = Boolean(progress) && !installed;
  const detail = progress?.totalBytes
    ? `${mb(progress.downloadedBytes)} / ${mb(progress.totalBytes)}${progress.percent != null ? ` (${progress.percent}%)` : ""}`
    : progress
      ? `${mb(progress.downloadedBytes)} downloaded`
      : null;
  return (
    <div
      data-open={entered ? true : undefined}
      role="status"
      aria-label={installed ? "Update installed" : `Captr ${shown?.version ?? ""} available`}
      className={`${panelMotionClass} ${panelOpenClass} translate-y-2 scale-[0.96] data-open:translate-y-0 data-open:scale-100 relative overflow-hidden rounded-[6px]`}
    >
      <BlockSurface />
      <span
        aria-hidden="true"
        className="absolute inset-0"
        style={{ background: "color-mix(in oklch, var(--panel-accent) 12%, transparent)" }}
      />
      <div className="relative z-10 flex flex-col gap-1.5 px-2.5 py-2">
        <div className="flex items-start gap-2">
          {installed ? (
            <CircleCheck className="mt-px size-3.5 shrink-0" style={{ color: "var(--state-success)" }} aria-hidden="true" />
          ) : (
            <ArrowDownToLine className="mt-px size-3.5 shrink-0 text-island-muted" aria-hidden="true" />
          )}
          <span className="line-clamp-3 min-w-0 flex-1 text-[10px] leading-snug break-words text-island-ink">
            {installed ? (
              <>Update installed{shown ? ` · Captr ${shown.version}` : ""}. Restart to finish.</>
            ) : shown ? (
              <>
                Captr {shown.version} available{shown.notes ? ` — ${shown.notes}` : ""}
              </>
            ) : null}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-5 shrink-0 text-island-faint outline-none hover:text-island-ink focus-visible:ring-2 focus-visible:ring-brand/60"
            aria-label="Dismiss update"
            onClick={onDismiss}
          >
            <X className="size-3" aria-hidden="true" />
          </Button>
        </div>
        {installing && (
          <div
            className="h-1 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress?.percent ?? undefined}
            aria-label={detail ?? "Downloading update"}
          >
            {progress?.percent != null ? (
              <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress.percent}%`, background: "var(--panel-accent)" }} />
            ) : (
              <div className="install-indeterminate h-full w-1/3 rounded-full" style={{ background: "var(--panel-accent)" }} />
            )}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {detail && !installed && <span className="min-w-0 flex-1 truncate text-[9px] text-island-muted tabular-nums">{detail}</span>}
          <span className="flex-1" />
          {installed ? (
            <Button variant="island" size="xs" className="h-6 px-2 text-[10px]" onClick={onRestart}>
              <RotateCw className="size-3" aria-hidden="true" /> Restart now
            </Button>
          ) : (
            <Button variant="island" size="xs" className="h-6 px-2 text-[10px]" disabled={installing} onClick={onInstall}>
              {installing ? (
                <>
                  <LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Installing…
                </>
              ) : (
                "Install update"
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Separate status panel: error/success toasts stacked below the toolbar
 * panel (the window grows by TOAST_EXTRA_HEIGHT per toast so nothing
 * overlaps). Errors stick until dismissed; successes auto-dismiss.
 */
export function StatusToasts({
  error,
  notice,
  progress,
  updateInfo,
  updateProgress,
  updateInstalled,
  onInstallUpdate,
  onRestartApp,
  onDismissUpdate,
  onDismissError,
  onDismissNotice,
  className,
  style,
}: {
  error: string;
  notice: string;
  /** Active local-model install, or null. */
  progress?: InstallProgress | null;
  /** Available app update, or null. */
  updateInfo?: UpdateInfo | null;
  /** In-flight update download, or null. */
  updateProgress?: UpdateProgress | null;
  updateInstalled?: boolean;
  onInstallUpdate?: () => void;
  onRestartApp?: () => void;
  onDismissUpdate?: () => void;
  onDismissError: () => void;
  onDismissNotice: () => void;
  /** Viewport positioning, e.g. `absolute inset-x-2 top-full mt-11` inside the panel. */
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`pointer-events-none z-40 flex flex-col gap-1.5 transition-[opacity] duration-200 ${className ?? ""}`} style={style}>
      <ToastItem open={Boolean(error)} tone="error" message={error} onDismiss={onDismissError} />
      <ToastItem open={Boolean(notice)} tone="success" message={notice} onDismiss={onDismissNotice} autoDismissMs={5000} />
      {progress && <ProgressItem progress={progress} />}
      <UpdateItem
        info={updateInfo ?? null}
        progress={updateProgress ?? null}
        installed={Boolean(updateInstalled)}
        onInstall={() => onInstallUpdate?.()}
        onRestart={() => onRestartApp?.()}
        onDismiss={() => onDismissUpdate?.()}
      />
    </div>
  );
}
