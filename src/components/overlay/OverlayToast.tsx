import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = { text: string; state: string; busy?: boolean };

/** Sileo-style status pill: state token drives the badge and title colour.
 *  While `busy` (OCR / translation running) the dot becomes a spinner. */
export function OverlayToast({ text, state, busy }: Props) {
  return (
    <div className="overlay-toast" data-state={state} role="status" aria-live="polite" aria-busy={busy || undefined}>
      <span className={cn("toast-dot", busy && "toast-dot-busy")} aria-hidden="true">
        {busy && <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />}
      </span>
      {text}
    </div>
  );
}
