import { useEffect, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleCheck, CircleX, X } from "lucide-react";
import { spring } from "@/lib/motion";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { Button } from "@/components/ui/button";

type Tone = "error" | "success";

function ToastItem({
  tone,
  message,
  onDismiss,
  autoDismissMs,
}: {
  tone: Tone;
  message: string;
  onDismiss: () => void;
  autoDismissMs?: number;
}) {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!autoDismissMs) return;
    const timer = window.setTimeout(onDismiss, autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [autoDismissMs, onDismiss]);

  const Icon = tone === "error" ? CircleX : CircleCheck;
  return (
    <motion.div
      role={tone === "error" ? "alert" : "status"}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
      transition={reduce ? { duration: 0.08 } : spring}
      className="pointer-events-auto relative overflow-hidden rounded-[6px]"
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
          {message}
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
    </motion.div>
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
  onDismissError,
  onDismissNotice,
  className,
  style,
}: {
  error: string;
  notice: string;
  onDismissError: () => void;
  onDismissNotice: () => void;
  /** Viewport positioning, e.g. `absolute inset-x-2 top-full mt-11` inside the panel. */
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`pointer-events-none z-40 flex flex-col gap-1.5 ${className ?? ""}`} style={style}>
      <AnimatePresence initial={false}>
        {error && <ToastItem key="error" tone="error" message={error} onDismiss={onDismissError} />}
        {notice && (
          <ToastItem key="notice" tone="success" message={notice} onDismiss={onDismissNotice} autoDismissMs={5000} />
        )}
      </AnimatePresence>
    </div>
  );
}
