export type Dock = "none" | "left" | "bottom" | "right" | "top";
export type Shape = { width: number; height: number };
export type Geometry = {
  position: { x: number; y: number };
  size: { width: number; height: number };
  scaleFactor: number;
};

export const DEFAULT_DOCK: Dock = "right";
/** 98px control card + 2px gap + 38px status slip + 6px breathing room. */
export const FULL: Shape = { width: 340, height: 144 };
export const FULL_OPTIONS: Shape = { width: 340, height: 430 };
export const PILL: Shape = { width: 300, height: 48 };
/** Resting dock: a slim rail that runs along the screen edge. */
export const RAIL_THICKNESS = 44;
export const RAIL_MARGIN = 24;
export const MOTION_MS = 140;
export const PEEK_LEAVE_MS = 120;
export const EDGE_SNAP = 12;

/** A docked panel rests as a screen-edge rail, reveals a card on hover, and
 *  pins that card open when expanded. */
export function shapeFor(
  collapsed: boolean,
  dock: Dock,
  optionsOpen: boolean,
  expanded = false,
  peek = false,
  monitor?: Geometry,
): Shape {
  if (optionsOpen) return FULL_OPTIONS;
  if (dock !== "none") {
    if (expanded) return collapsed ? PILL : FULL;
    if (peek) return FULL;
    if (!monitor) return { width: RAIL_THICKNESS, height: RAIL_THICKNESS };
    const long = Math.round(
      (dock === "left" || dock === "right" ? monitor.size.height : monitor.size.width) /
        monitor.scaleFactor,
    ) - RAIL_MARGIN * 2;
    return dock === "left" || dock === "right"
      ? { width: RAIL_THICKNESS, height: long }
      : { width: long, height: RAIL_THICKNESS };
  }
  return collapsed ? PILL : FULL;
}

/** Rail or card: both sit flush against the chosen edge and run along it. */
export function dockPosition(
  dock: Dock,
  shape: Shape,
  monitor: Geometry,
): { x: number; y: number } {
  const width = Math.round(shape.width * monitor.scaleFactor);
  const height = Math.round(shape.height * monitor.scaleFactor);
  const { x, y } = monitor.position;
  const centerX = x + Math.round((monitor.size.width - width) / 2);
  const centerY = y + Math.round((monitor.size.height - height) / 2);
  if (dock === "left") return { x, y: centerY };
  if (dock === "right") return { x: x + monitor.size.width - width, y: centerY };
  if (dock === "top") return { x: centerX, y };
  if (dock === "bottom") return { x: centerX, y: y + monitor.size.height - height };
  return { x: centerX, y: centerY };
}

export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export function touchedEdge(
  pos: { x: number; y: number },
  size: { width: number; height: number },
  monitor: Geometry,
): Dock {
  const threshold = EDGE_SNAP * monitor.scaleFactor;
  const gaps: Record<Exclude<Dock, "none">, number> = {
    left: Math.max(0, pos.x - monitor.position.x),
    right: Math.max(0, monitor.position.x + monitor.size.width - (pos.x + size.width)),
    top: Math.max(0, pos.y - monitor.position.y),
    bottom: Math.max(0, monitor.position.y + monitor.size.height - (pos.y + size.height)),
  };
  const sides = (Object.keys(gaps) as Exclude<Dock, "none">[])
    .filter((side) => gaps[side] <= threshold)
    .sort((a, b) => gaps[a] - gaps[b]);
  return sides[0] ?? "none";
}
