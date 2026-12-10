import { useEffect, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";

type Hint = { edge: string; x: number; y: number; w: number; h: number; label?: string };

/** Label placement: inward from the landing tab (8px gap), centered on it
 *  along the edge — never extends past the screen edge it's docking to. */
function labelStyle(hint: Hint): CSSProperties {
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

/** Fullscreen glows marking where the panel will dock, shown while dragging
    near a screen edge (one per previewed edge — two in a corner). The
    toolbar window sends normalized monitor rects. */
export function DockHint() {
  const [hints, setHints] = useState<Hint[]>([]);

  useEffect(() => {
    let dispose = () => {};
    listen<Hint[]>("dock-hint", ({ payload }) => setHints(payload)).then((fn) => {
      dispose = fn;
    });
    return () => dispose();
  }, []);

  if (hints.length === 0) return null;
  const labeled = hints.find((h) => h.label);
  return (
    <div data-status="live" className="relative h-full w-full" aria-hidden="true">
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
          className="absolute whitespace-nowrap rounded-full border border-white/15 bg-black/80 px-2.5 py-1 text-[10px] font-medium text-white shadow-lg"
        >
          {labeled.label}
        </span>
      )}
    </div>
  );
}
