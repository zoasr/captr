import { LoaderCircle } from "lucide-react";
import type { WorkerState } from "@/types";
import { cn } from "@/lib/utils";
import { Badge } from "./badge";

const tones = {
  ready: { dot: "bg-ready", text: "text-ready" },
  error: { dot: "bg-danger", text: "text-danger" },
  cold: { dot: "bg-amber-400 animate-pulse", text: "text-amber-300" },
  active: { dot: "bg-amber-400", text: "text-amber-300" },
} as const;

export function StatusChip({ label, state }: { label: string; state: WorkerState }) {
  const tone =
    state.status === "ready"
      ? "ready"
      : state.status === "error"
        ? "error"
        : state.status === "cold"
          ? "cold"
          : "active";
  const colors = tones[tone];
  const spinning = state.status === "busy" || state.status === "warming" || state.status === "starting";
  return (
    <Badge
      variant="outline"
      title={`${label}: ${state.detail}`}
      aria-label={`${label} worker: ${state.status}. ${state.detail}`}
      className="h-5 gap-1 border-white/[0.08] bg-white/[0.05] px-1.5 text-[10px] text-island-muted"
    >
      {spinning ? (
        <LoaderCircle className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : (
        <span className={cn("size-1.5 shrink-0 rounded-full", colors.dot)} />
      )}
      {label}
      {/* Ready is the resting state: keep the chip narrow so the activity
          label + elapsed timer fit beside both chips (aria keeps the word). */}
      {state.status !== "ready" && (
        <span className={cn("font-semibold", colors.text)}>{state.status}</span>
      )}
    </Badge>
  );
}
