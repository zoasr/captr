import { useEffect, useRef, type ReactNode } from "react";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";

/** The expanded island: primary controls, options card, status slip and messages
 *  in a flex column. While grip-dragging, the content fades out and a morphing
 *  blob wraps the cursor at the grip point (top-left, 28×22) instead of a
 *  shrunken panel. The stack wrapper reports its natural height so the window
 *  can fit the content exactly while options are open. */
export function FullPanel({
  children,
  open,
  onHeightChange,
}: {
  children: ReactNode;
  open: boolean;
  onHeightChange?: (height: number) => void;
}) {
  const { mounted, entered } = usePresence(open);
  const stackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stackRef.current;
    if (!mounted || !el || !onHeightChange) return;
    onHeightChange(el.offsetHeight);
    const observer = new ResizeObserver(() => onHeightChange(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [mounted, onHeightChange]);

  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      className={`${panelMotionClass} ${panelOpenClass} scale-95 data-open:scale-100 absolute inset-0 flex flex-col`}
    >
      {/* Drag start: the stack contracts toward the grip (28×22, the blob's
          center) and blurs out on the same spring the blob grows in on, so
          panel→blob reads as one morph; release reverses it by retargeting. */}
      <div
        ref={stackRef}
        className="flex flex-col gap-[2px] pb-[6px] transition-[opacity,transform,filter] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] [transform-origin:28px_22px] group-data-[dragging=true]:pointer-events-none group-data-[dragging=true]:opacity-0 group-data-[dragging=true]:scale-[0.92] group-data-[dragging=true]:blur-[2px] motion-reduce:transition-[opacity] motion-reduce:duration-[80ms] motion-reduce:transform-none motion-reduce:filter-none"
      >
        {children}
      </div>
      <span
        aria-hidden="true"
        style={{ inset: "auto", left: 6, top: 0, width: 44, height: 44, borderRadius: "50%" }}
        className="drag-blob block-surface pointer-events-none absolute opacity-0 scale-[0.6] transition-[opacity,scale] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] group-data-[dragging=true]:opacity-100 group-data-[dragging=true]:scale-100 group-data-[dragging=true]:animate-[drag-blob_1.8s_ease-in-out_infinite]"
      />
    </div>
  );
}
