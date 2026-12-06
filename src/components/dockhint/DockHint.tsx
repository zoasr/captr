import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

type Hint = { edge: string; x: number; y: number; w: number; h: number };

/** Fullscreen glow marking where the panel will dock, shown while dragging
    near a screen edge. The toolbar window sends normalized monitor rects. */
export function DockHint() {
  const [hint, setHint] = useState<Hint | null>(null);

  useEffect(() => {
    let dispose = () => {};
    listen<Hint>("dock-hint", ({ payload }) => setHint(payload)).then((fn) => {
      dispose = fn;
    });
    return () => dispose();
  }, []);

  if (!hint) return null;
  return (
    <div data-status="live" className="relative h-full w-full" aria-hidden="true">
      <div
        className={`dock-hint-glow dock-hint-${hint.edge}`}
        style={{
          left: `${hint.x * 100}%`,
          top: `${hint.y * 100}%`,
          width: `${hint.w * 100}%`,
          height: `${hint.h * 100}%`,
        }}
      />
    </div>
  );
}
