import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  text: string;
  meta?: string;
  hint?: string;
  state: string;
  busy?: boolean;
  live?: boolean;
};

/** Compact floating HUD pill at the top of the overlay: crisp status dot,
 *  primary label in foreground ink, and tabular-nums live metrics. */
export function OverlayToast({ text, meta, hint, state, busy, live }: Props) {
  return (
    <div
      className="overlay-toast"
      data-state={state}
      role="status"
      aria-live="polite"
      aria-busy={busy || undefined}
    >
      <span
        className={cn(
          "toast-dot",
          busy && "toast-dot-busy",
          live && !busy && "toast-dot-live",
        )}
        aria-hidden="true"
      >
        {busy && <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />}
      </span>
      <span className="toast-primary">{text}</span>
      {meta && <span className="toast-meta tabular-nums">{meta}</span>}
      {hint && <span className="toast-hint">{hint}</span>}
    </div>
  );
}
