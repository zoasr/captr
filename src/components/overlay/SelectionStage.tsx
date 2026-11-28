import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { percentStyle } from "../../lib/overlay";
import type { Rect } from "../../types";

type Props = {
  stageRef: RefObject<HTMLDivElement | null>;
  imageUrl: string;
  selection: Rect | null;
  onStart: (event: ReactPointerEvent) => void;
  onMove: (event: ReactPointerEvent) => void;
  onEnd: (event: ReactPointerEvent) => void;
  onCancel: () => void;
};

/** Full-screen capture with drag-to-select, shown before translation starts. */
export function SelectionStage({
  stageRef,
  imageUrl,
  selection,
  onStart,
  onMove,
  onEnd,
  onCancel,
}: Props) {
  return (
    <div
      className="overlay-stage"
      ref={stageRef}
      onPointerDown={onStart}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onCancel}
    >
      <img className="stage-capture" src={imageUrl} alt="" draggable={false} />
      {selection && <div className="selection" style={percentStyle(selection)} />}
    </div>
  );
}
