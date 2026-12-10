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
/** Fixed window size while options are open. The card's height animates in
 *  CSS (grid rows) inside it; sized to cover the tallest provider variant. */
export const FULL_OPTIONS: Shape = { width: 340, height: 580 };
export const PILL: Shape = { width: 332, height: 48 };
/** Resting dock: a short tab parked flush on a screen edge at any monitor size. */
export const RAIL_THICKNESS = 44;
export const TAB_LENGTH = 120;
export const RAIL_MARGIN = 24;
/** Grace before a docked peek retracts on pointer-leave. */
export const PEEK_LEAVE_MS = 200;
/** CSS presence exit (--card-duration / usePresence default). Window
 *  shrinks wait this long so outgoing panels finish their CSS exit in the
 *  old window; grows resize instantly and entrances play in the new one. */
export const PANEL_EXIT_MS = 280;
export const EDGE_SNAP = 12;

/** Extra window height while a Base UI Select popup is open, so the portal
 *  popup isn't clipped by the small FULL/PILL window. Popups are height-
 *  capped and scroll internally (select.tsx max-h 15rem), so this only
 *  needs the capped popup plus its offset below the trigger. */
export const DROPDOWN_EXTRA_HEIGHT = 260;
export const OPTIONS_DROPDOWN_EXTRA_HEIGHT = 120;
/** Window height reserved per visible status toast, below the panel. */
export const TOAST_EXTRA_HEIGHT = 68;
/** Extra window height when the status bar's second detail line is open
 *  (two 10px lines + gap/padding over the 38px slip). Only FULL-based
 *  shapes grow — pill/peek rail keep their fixed heights. */
export const STATUS_DETAIL_EXTRA_HEIGHT = 32;

/** A docked panel rests as a screen-edge rail, reveals a card on hover, and
 *  pins that card open when expanded. */
export function shapeFor(
  collapsed: boolean,
  dock: Dock,
  optionsOpen: boolean,
  expanded = false,
  peek = false,
  monitor?: Geometry,
  toastCount = 0,
  dropdownOpen = false,
  detailOpen = false,
): Shape {
  const grow = (shape: Shape, extra = DROPDOWN_EXTRA_HEIGHT, includeDetail = false): Shape => {
    const add =
      (dropdownOpen ? extra : 0) +
      toastCount * TOAST_EXTRA_HEIGHT +
      (includeDetail && detailOpen ? STATUS_DETAIL_EXTRA_HEIGHT : 0);
    return add ? { ...shape, height: shape.height + add } : shape;
  };
  // Fixed token height (no JS layout measurement): the options card
  // animates its in-flow height in CSS (grid 0fr->1fr) inside this window;
  // any slack is transparent space below the stack in the window.
  if (optionsOpen) {
    return grow(FULL_OPTIONS, OPTIONS_DROPDOWN_EXTRA_HEIGHT);
  }
  if (dock !== "none") {
    if (expanded) return grow(collapsed ? PILL : FULL, DROPDOWN_EXTRA_HEIGHT, !collapsed);
    if (peek) return grow(FULL, DROPDOWN_EXTRA_HEIGHT, true);
    const vertical = dock === "left" || dock === "right";
    if (!monitor) return vertical ? { width: 40, height: TAB_LENGTH } : { width: TAB_LENGTH, height: 40 };
    const scale = monitor.scaleFactor || 1;
    const long = (vertical ? monitor.size.height : monitor.size.width) / scale;
    const short = (vertical ? monitor.size.width : monitor.size.height) / scale;
    // Fixed-feel tab at desktop sizes, shrinking to fit small/short edges.
    const length = Math.max(40, Math.min(TAB_LENGTH, Math.round(long) - RAIL_MARGIN * 2));
    const thickness = Math.max(32, Math.min(RAIL_THICKNESS, Math.round(short * 0.045)));
    return vertical ? { width: thickness, height: length } : { width: length, height: thickness };
  }
  return grow(collapsed ? PILL : FULL, DROPDOWN_EXTRA_HEIGHT, !collapsed);
}

/** Rail or card: both sit flush against the chosen edge and run along it.
 *  `along` (physical px from the monitor origin, center-based) preserves
 *  the drop point along the edge instead of always re-centering; omitted
 *  centers. It is shape-independent, so peek↔rail resizes keep their spot. */
export function dockPosition(
  dock: Dock,
  shape: Shape,
  monitor: Geometry,
  along?: number,
): { x: number; y: number } {
  const width = Math.round(shape.width * monitor.scaleFactor);
  const height = Math.round(shape.height * monitor.scaleFactor);
  const { x, y } = monitor.position;
  let centerX = x + Math.round((monitor.size.width - width) / 2);
  let centerY = y + Math.round((monitor.size.height - height) / 2);
  if (along !== undefined) {
    // `along` is center-based, but centerX/centerY here are the window's
    // top/left coordinates — convert, or the panel lands half a size past
    // the drop point (down/right) on every resize.
    if (dock === "left" || dock === "right") centerY = y + along - Math.round(height / 2);
    else centerX = x + along - Math.round(width / 2);
  }
  // Flush to the docked edge, always fully inside the monitor at any size.
  const clampX = (value: number) =>
    Math.min(Math.max(value, x), Math.max(x, x + monitor.size.width - width));
  const clampY = (value: number) =>
    Math.min(Math.max(value, y), Math.max(y, y + monitor.size.height - height));
  if (dock === "left") return { x: clampX(x), y: clampY(centerY) };
  if (dock === "right") return { x: clampX(x + monitor.size.width - width), y: clampY(centerY) };
  if (dock === "top") return { x: clampX(centerX), y: clampY(y) };
  if (dock === "bottom") return { x: clampX(centerX), y: clampY(y + monitor.size.height - height) };
  return { x: clampX(centerX), y: clampY(centerY) };
}

function edgesWithin(
  gaps: Record<Exclude<Dock, "none">, number>,
  limit: number,
): Exclude<Dock, "none">[] {
  return (Object.keys(gaps) as Exclude<Dock, "none">[])
    .filter((side) => gaps[side] <= limit)
    .sort((a, b) => gaps[a] - gaps[b]);
}

/** Edges within `threshold` logical px of the window, nearest first. Two
    entries means a corner. Overshoot past an edge counts as touching it. */
export function nearEdges(
  pos: { x: number; y: number },
  size: { width: number; height: number },
  monitor: Geometry,
  threshold: number = EDGE_SNAP,
): Exclude<Dock, "none">[] {
  return edgesWithin(
    {
      left: Math.max(0, pos.x - monitor.position.x),
      right: Math.max(0, monitor.position.x + monitor.size.width - (pos.x + size.width)),
      top: Math.max(0, pos.y - monitor.position.y),
      bottom: Math.max(0, monitor.position.y + monitor.size.height - (pos.y + size.height)),
    },
    threshold * monitor.scaleFactor,
  );
}

/** Edges within `threshold` logical px of a physical point (the cursor while
    dragging). Two entries means a corner. */
export function pointNearEdges(
  point: { x: number; y: number },
  monitor: Geometry,
  threshold: number = EDGE_SNAP,
): Exclude<Dock, "none">[] {
  return edgesWithin(
    {
      left: Math.max(0, point.x - monitor.position.x),
      right: Math.max(0, monitor.position.x + monitor.size.width - point.x),
      top: Math.max(0, point.y - monitor.position.y),
      bottom: Math.max(0, monitor.position.y + monitor.size.height - point.y),
    },
    threshold * monitor.scaleFactor,
  );
}
