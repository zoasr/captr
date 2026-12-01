import type { WorkerState } from "@/types";
import { cn } from "@/lib/utils";
import { Badge } from "./badge";

const tones = {
  ready: { dot: "bg-ready", text: "text-ready" },
  error: { dot: "bg-danger", text: "text-danger" },
  cold: { dot: "bg-brand", text: "text-brand" },
  active: { dot: "bg-amber-400", text: "text-amber-300" },
} as const;

export function StatusChip({ label, state }: { label: string; state: WorkerState }) {
  const tone =
    state.status === "ready"
      ? "ready"
      : state.status === "error"
        ? "error"
        : state.status === "cold" || state.status === "starting"
          ? "cold"
          : "active";
  const colors = tones[tone];
  return (
    <Badge
      variant="outline"
      title={`${label}: ${state.detail}`}
      className="h-5 gap-1.5 border-white/[0.08] bg-white/[0.05] px-2 text-[10px] text-island-muted"
    >
      <span className={cn("size-1.5 rounded-full", colors.dot)} />
      {label}
      <span className={cn("font-semibold", colors.text)}>{state.status}</span>
    </Badge>
  );
}
