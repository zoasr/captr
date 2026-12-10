import type { ReactNode } from "react";
import { dockPreviewBlobStyle, panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import { FULL, RAIL_THICKNESS, TAB_LENGTH, type Dock } from "@/lib/geometry";

/** Docked rail rect as clip-path insets (% of the FULL window), so the
 *  panel reveals/collapses from the resting tab rect in pure CSS while the
 *  window itself resizes instantly (see useToolbarPanel.applyPanel). */
const pct = (n: number) => `${Number(n.toFixed(2))}%`;
const DOCK_CLIP: Partial<Record<Dock, string>> = {
  right: `[clip-path:inset(${pct(((FULL.height - TAB_LENGTH) / 2 / FULL.height) * 100)}_0_${pct(((FULL.height - TAB_LENGTH) / 2 / FULL.height) * 100)}_${pct(((FULL.width - RAIL_THICKNESS) / FULL.width) * 100)})]`,
  left: `[clip-path:inset(${pct(((FULL.height - TAB_LENGTH) / 2 / FULL.height) * 100)}_${pct(((FULL.width - RAIL_THICKNESS) / FULL.width) * 100)}_${pct(((FULL.height - TAB_LENGTH) / 2 / FULL.height) * 100)}_0)]`,
  top: `[clip-path:inset(0_${pct(((FULL.width - TAB_LENGTH) / 2 / FULL.width) * 100)}_${pct(((FULL.height - RAIL_THICKNESS) / FULL.height) * 100)}_${pct(((FULL.width - TAB_LENGTH) / 2 / FULL.width) * 100)})]`,
  bottom: `[clip-path:inset(${pct(((FULL.height - RAIL_THICKNESS) / FULL.height) * 100)}_${pct(((FULL.width - TAB_LENGTH) / 2 / FULL.width) * 100)}_0_${pct(((FULL.width - TAB_LENGTH) / 2 / FULL.width) * 100)})]`,
};
const DOCK_ORIGIN: Partial<Record<Dock, string>> = {
  right: "100% 50%",
  left: "0 50%",
  top: "50% 0",
  bottom: "50% 100%",
};

/** The expanded island: primary controls, options card, status slip and messages
 *  in a flex column. While grip-dragging, the content fades out and a morphing
 *  blob wraps the cursor at the grip point (top-left, 28×22) instead of a
 *  shrunken panel. Height animation (options row) is pure CSS grid inside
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
  /** First active dock-preview edge while dragging (blob morphs to the
   *  docked rail shape flush to this edge). */
  dockPreviewEdge?: Dock;
}) {
  const { mounted, entered } = usePresence(open);

  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      style={dock !== "none" ? { transformOrigin: DOCK_ORIGIN[dock] } : undefined}
      className={`${panelMotionClass} ${panelOpenClass} scale-95 data-open:scale-100 absolute inset-0 flex flex-col ${dock !== "none" ? `${DOCK_CLIP[dock]} data-open:[clip-path:inset(0_0_0_0)]` : ""}`}
    >
      {/* Drag start: the stack contracts toward the grip (28×22, the blob's
          center) and blurs out on the same spring the blob grows in on, so
          panel→blob reads as one morph; release reverses it by retargeting. */}
      <div
        className="flex flex-1 min-h-0 flex-col gap-[2px] pb-[6px] transition-[opacity,transform,filter] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] [transform-origin:28px_22px] group-data-[dragging=true]:pointer-events-none group-data-[dragging=true]:opacity-0 group-data-[dragging=true]:scale-[0.92] group-data-[dragging=true]:blur-[2px] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms] motion-reduce:transform-none motion-reduce:filter-none"
      >
        {children}
      </div>
      <span
        aria-hidden="true"
        style={{
          inset: "auto",
          left: 6,
          top: 0,
          width: 44,
          height: 44,
          borderRadius: "50%",
          ...dockPreviewBlobStyle(dockPreviewEdge),
        }}
        className="drag-blob block-surface pointer-events-none absolute opacity-0 scale-[0.6] transition-[opacity,scale,width,height,left,top,border-radius] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] group-data-[dragging=true]:opacity-100 group-data-[dragging=true]:scale-100 group-data-[dragging=true]:animate-[drag-blob_1.8s_ease-in-out_infinite]"
      />
    </div>
  );
}
