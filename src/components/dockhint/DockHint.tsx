import { useEffect, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";

export type DockHintItem = {
  edge: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
};

export type DockHintPayload =
  | DockHintItem[]
  | { hints: DockHintItem[]; status?: string };

/** Label placement: inward from the landing tab (8px gap), centered on it
 *  along the edge — never extends past the screen edge it's docking to. */
function labelStyle(hint: DockHintItem): CSSProperties {
  const cx = (hint.x + hint.w / 2) * 100;
  const cy = (hint.y + hint.h / 2) * 100;
  switch (hint.edge) {
    case "right":
      return { right: `calc(${(1 - hint.x) * 100}% + 8px)`, top: `${cy}%`, transform: "translateY(-50%)" };
    case "left":
      return { left: `calc(${(hint.x + hint.w) * 100}% + 8px)`, top: `${cy}%`, transform: "translateY(-50%)" };
    case "top":
      return { top: `calc(${(hint.y + hint.h) * 100}% + 8px)`, left: `${cx}%`, transform: "translateX(-50%)" };
    case "bottom":
      return { bottom: `calc(${(1 - (hint.y + hint.h)) * 100}% + 8px)`, left: `${cx}%`, transform: "translateX(-50%)" };
    default:
      return { left: `${cx}%`, top: `${cy}%`, transform: "translate(-50%, -50%)" };
  }
}

/** Fullscreen landing preview marking where the panel will dock, shown while
    dragging near a screen edge. The toolbar window sends normalized monitor rects. */
export function DockHint() {
  const [hints, setHints] = useState<DockHintItem[]>([]);
  const [status, setStatus] = useState<string>("live");

  useEffect(() => {
    let dispose = () => {};
    listen<DockHintPayload>("dock-hint", ({ payload }) => {
      if (Array.isArray(payload)) {
        setHints(payload);
      } else {
        setHints(payload.hints);
        if (payload.status) setStatus(payload.status);
      }
    }).then((fn) => {
      dispose = fn;
    });
    return () => dispose();
  }, []);

  if (hints.length === 0) return null;
  const labeled = hints.find((h) => h.label);
  return (
    <div data-status={status} className="relative h-full w-full" aria-hidden="true">
      {hints.map((hint) => (
        <div
          key={hint.edge}
          className={`dock-hint-glow dock-hint-${hint.edge}`}
          style={{
            left: `${hint.x * 100}%`,
            top: `${hint.y * 100}%`,
            width: `${hint.w * 100}%`,
            height: `${hint.h * 100}%`,
          }}
        />
      ))}
      {labeled?.label && (
        <span
          style={labelStyle(labeled)}
          className="dock-hint-label absolute whitespace-nowrap rounded-[6px] border border-[var(--block-edge-strong)] bg-[var(--block-fill-solid)] px-2.5 py-1 text-[10px] font-medium text-[var(--block-ink)] shadow-[0_12px_28px_-8px_var(--shadow-strong)]"
        >
          {labeled.label}
        </span>
      )}
    </div>
  );
}
