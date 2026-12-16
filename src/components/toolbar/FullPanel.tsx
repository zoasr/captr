import type { ReactNode } from "react";
import { DOCK_EDGE_GLOW, panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import type { Dock } from "@/lib/geometry";
import { cn } from "@/lib/utils";

const DOCK_ORIGIN: Partial<Record<Dock, string>> = {
  right: "100% 50%",
  left: "0% 50%",
  top: "50% 0%",
  bottom: "50% 100%",
};

const DOCK_CLOSED_OFFSET: Partial<Record<Dock, string>> = {
  right: "translate-x-3",
  left: "-translate-x-3",
  top: "-translate-y-2",
  bottom: "translate-y-2",
};

/** The expanded island: primary controls, options card, status slip and messages
 *  in a flex column. While grip-dragging, the stack stays visible and gently
 *  condenses around the grip (28×22) so positioning against screen edges stays
 *  visually grounded. Height animation (options row) is pure CSS grid inside
 *  the stack; no JS layout measurement. */
export function FullPanel({
  children,
  open,
  dock = "none",
  dockPreviewEdge,
}: {
  children: ReactNode;
  open: boolean;
  dock?: Dock;
  /** First active dock-preview edge while dragging. */
  dockPreviewEdge?: Dock;
}) {
  const { mounted, entered } = usePresence(open);

  if (!mounted) return null;
  const closedOffset = dock !== "none" ? DOCK_CLOSED_OFFSET[dock] : "";
  const previewEdge = dockPreviewEdge && dockPreviewEdge !== "none" ? dockPreviewEdge : undefined;
  return (
    <div
      data-open={entered ? true : undefined}
      style={dock !== "none" ? { transformOrigin: DOCK_ORIGIN[dock] } : undefined}
      className={cn(
        panelMotionClass,
        panelOpenClass,
        "scale-[0.96] data-open:scale-100 data-open:translate-x-0 data-open:translate-y-0 absolute inset-0 flex flex-col",
        closedOffset,
      )}
    >
      <div
        className="relative flex flex-1 min-h-0 flex-col gap-[2px] pb-[6px] transition-[opacity,transform] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] [transform-origin:28px_22px] group-data-[dragging=true]:pointer-events-none group-data-[dragging=true]:opacity-90 group-data-[dragging=true]:scale-[0.98] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms] motion-reduce:transform-none"
      >
        {children}
        {previewEdge && (
          <span
            aria-hidden="true"
            className={cn(
              "status-tick pointer-events-none absolute z-30 hidden shadow-[0_0_10px_var(--panel-accent)] group-data-[dragging=true]:block",
              DOCK_EDGE_GLOW[previewEdge],
            )}
          />
        )}
      </div>
    </div>
  );
}
