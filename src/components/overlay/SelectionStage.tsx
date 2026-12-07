import { useEffect, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { Rnd } from "react-rnd";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { percentStyle } from "../../lib/overlay";
import type { Rect } from "../../types";

type Props = {
  stageRef: RefObject<HTMLDivElement | null>;
  imageUrl: string;
  selection: Rect | null;
  /** True when not drawing a brand-new region: a committed region can be moved/resized. */
  adjusting: boolean;
  onStart: (event: ReactPointerEvent) => void;
  onMove: (event: ReactPointerEvent) => void;
  onEnd: (event: ReactPointerEvent) => void;
  onCancel: () => void;
  onPreview: (rect: Rect) => void;
  /** Gesture finished; the rect may be pending confirmation in the parent. */
  onAdjustEnd: (rect: Rect) => void;
  /** Selection differs from the pre-adjust region: show Confirm/Cancel. */
  showActions: boolean;
  onConfirm: () => void;
  onCancelAdjust: () => void;
};

// Square grips centered on each edge/corner; spread over re-resizable's strip defaults.
const grip = {
  width: 16,
  height: 16,
  background: "#60a5fa",
  border: "2px solid #fff",
  borderRadius: 4,
  boxShadow: "0 1px 4px rgb(0 0 0 / 0.55)",
  zIndex: 2,
} as const;
const handleStyles = {
  top: { ...grip, left: "50%", top: -8, marginLeft: -8, cursor: "ns-resize" },
  bottom: { ...grip, left: "50%", bottom: -8, marginLeft: -8, cursor: "ns-resize" },
  left: { ...grip, top: "50%", left: -8, marginTop: -8, cursor: "ew-resize" },
  right: { ...grip, top: "50%", right: -8, marginTop: -8, cursor: "ew-resize" },
  topLeft: { ...grip, left: -8, top: -8, cursor: "nw-resize" },
  topRight: { ...grip, right: -8, top: -8, cursor: "ne-resize" },
  bottomLeft: { ...grip, left: -8, bottom: -8, cursor: "sw-resize" },
  bottomRight: { ...grip, right: -8, bottom: -8, cursor: "se-resize" },
};

/** Full-screen capture with drag-to-select, shown before translation starts.
    When a region is already committed, it renders as a draggable/resizable box:
    drag inside to move, drag a handle to resize, release, then Confirm/Cancel. */
export function SelectionStage({
  stageRef,
  imageUrl,
  selection,
  adjusting,
  onStart,
  onMove,
  onEnd,
  onCancel,
  onPreview,
  onAdjustEnd,
  showActions,
  onConfirm,
  onCancelAdjust,
}: Props) {
  // react-rnd works in stage pixels; the app state is normalized 0..1.
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [gesturing, setGesturing] = useState(false);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stageRef]);

  const { width: stageW, height: stageH } = stageSize;
  const showBox =
    adjusting && !!selection && selection.width > 0.004 && selection.height > 0.004 && stageW > 0 && stageH > 0;

  const toRect = (x: number, y: number, width: number, height: number): Rect => ({
    x: Math.max(0, Math.min(1, x / stageW)),
    y: Math.max(0, Math.min(1, y / stageH)),
    width: Math.max(0, Math.min(1, width / stageW)),
    height: Math.max(0, Math.min(1, height / stageH)),
  });

  const endGesture = (rect: Rect) => {
    setGesturing(false);
    onAdjustEnd(rect);
  };

  // Failsafe: if rnd's stop callback is ever missed (release outside the
  // window), a stuck `gesturing` would keep Confirm/Cancel hidden forever.
  useEffect(() => {
    const clear = () => setGesturing(false);
    window.addEventListener("blur", clear);
    return () => window.removeEventListener("blur", clear);
  }, []);

  return (
    <div
      className="overlay-stage"
      ref={stageRef}
      onPointerDown={onStart}
      onPointerMove={onMove}
      onPointerUp={(event) => {
        setGesturing(false);
        onEnd(event);
      }}
      onPointerCancel={() => {
        setGesturing(false);
        onCancel();
      }}
    >
      <img className="stage-capture" src={imageUrl} alt="" draggable={false} />
      {selection && !showBox && <div className="selection" style={percentStyle(selection)} />}
      {showBox && selection && (
        <Rnd
          className="selection selection-box"
          bounds="parent"
          position={{ x: selection.x * stageW, y: selection.y * stageH }}
          size={{ width: selection.width * stageW, height: selection.height * stageH }}
          minWidth={stageW * 0.005}
          minHeight={stageH * 0.005}
          resizeHandleStyles={handleStyles}
          enableUserSelectHack={false}
          onDragStart={() => setGesturing(true)}
          onResizeStart={() => setGesturing(true)}
          onDrag={(_e, data) =>
            onPreview(toRect(data.x, data.y, data.node.offsetWidth, data.node.offsetHeight))
          }
          onResize={(_e, _dir, ref, _delta, position) =>
            onPreview(toRect(position.x, position.y, ref.offsetWidth, ref.offsetHeight))
          }
          onDragStop={(_e, data) =>
            endGesture(toRect(data.x, data.y, data.node.offsetWidth, data.node.offsetHeight))
          }
          onResizeStop={(_e, _dir, ref, _delta, position) =>
            endGesture(toRect(position.x, position.y, ref.offsetWidth, ref.offsetHeight))
          }
        />
      )}
      {showBox && selection && showActions && !gesturing && (
        <div
          className="selection-actions"
          style={actionsStyle(selection, stageW, stageH)}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Button type="button" variant="ghost" size="sm" className="selection-action confirm" onClick={onConfirm} aria-label="Confirm region">
            <Check size={14} aria-hidden="true" />
            Confirm
          </Button>
          <Button type="button" variant="ghost" size="sm" className="selection-action cancel" onClick={onCancelAdjust} aria-label="Cancel adjustment">
            <X size={14} aria-hidden="true" />
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

/** Centered under the box, flipped above when the box sits at the screen bottom. */
function actionsStyle(selection: Rect, stageW: number, stageH: number) {
  const centerX = Math.max(76, Math.min(stageW - 76, (selection.x + selection.width / 2) * stageW));
  const below = selection.y + selection.height;
  return {
    left: centerX,
    top: below * stageH,
    transform: below > 0.88 ? "translate(-50%, calc(-100% - 22px))" : "translate(-50%, 10px)",
  } as const;
}
