import type { ReactNode } from "react";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";

/** The expanded island: primary controls, options card, status slip and messages.
 *  While grip-dragging, the content fades out and a morphing blob wraps the
 *  cursor at the grip point (top-left, 28×22) instead of a shrunken panel. */
export function FullPanel({ children, open }: { children: ReactNode; open: boolean }) {
  const { mounted, entered } = usePresence(open);
  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      className={`${panelMotionClass} ${panelOpenClass} scale-95 data-open:scale-100 absolute inset-0 flex flex-col group-data-[dragging=true]:[&>*:not(.drag-blob)]:pointer-events-none group-data-[dragging=true]:[&>*:not(.drag-blob)]:opacity-0`}
    >
      {children}
      <span
        aria-hidden="true"
        style={{ inset: "auto", left: 6, top: 0, width: 44, height: 44, borderRadius: "50%" }}
        className="drag-blob block-surface pointer-events-none absolute opacity-0 scale-[0.6] transition-[opacity,scale] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] group-data-[dragging=true]:opacity-100 group-data-[dragging=true]:scale-100 group-data-[dragging=true]:animate-[drag-blob_1.8s_ease-in-out_infinite]"
      />
    </div>
  );
}
