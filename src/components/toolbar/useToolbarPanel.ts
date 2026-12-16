import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import {
  currentMonitor,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
  Window,
} from "@tauri-apps/api/window";
import {
  DEFAULT_DOCK,
  dockPosition,
  EDGE_SNAP,
  nearEdges,
  PANEL_EXIT_MS,
  PEEK_LEAVE_MS,
  pointNearEdges,
  shapeFor,
  type Dock,
} from "../../lib/geometry";

/**
 * Window shape, edge snapping and hover peek for the floating toolbar.
 * All animation state lives in refs so the render state can stay minimal.
 */
export function useToolbarPanel(initialDock: Dock = "none", panelStatus = "live") {
  const [collapsed, setCollapsed] = useState(false);
  const [dock, setDock] = useState<Dock>(initialDock);
  /** Edges the dragged panel is touching right now; empty when not near any. */
  const [dockPreview, setDockPreview] = useState<Exclude<Dock, "none">[]>([]);
  const dockPreviewLabel = dockPreview.length
    ? `Release to dock ${[
        dockPreview.includes("top") ? "top" : dockPreview.includes("bottom") ? "bottom" : "",
        dockPreview.includes("left") ? "left" : dockPreview.includes("right") ? "right" : "",
      ]
        .filter(Boolean)
        .join("-")}`
    : "";
  const [peekOpen, setPeekOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  /** Grip-drag in progress: panels visually collapse to a blob at the cursor. */
  const [dragging, setDragging] = useState(false);
  const expandedRef = useRef(false);
  const optionsRef = useRef(false);
  const dropdownOpenRef = useRef(false);
  const toastCountRef = useRef(0);
  const detailOpenRef = useRef(false);
  const statusOpenRef = useRef(false);
  const hoverRef = useRef(false);
  const suppressPeekUntilLeaveRef = useRef(false);
  const collapsedRef = useRef(false);
  const dockRef = useRef<Dock>(initialDock);
  const peekRef = useRef(false);
  const motionRef = useRef(0);
  const snapTimerRef = useRef<number | undefined>(undefined);
  const peekTimerRef = useRef<number | undefined>(undefined);
  // setSize and setPosition both emit onMoved. Without this guard the snap
  // handler re-evaluates a dock mid-animation and fights itself.
  const programmaticMoveRef = useRef(0);
  // Only a user drag ending may commit a dock change. Programmatic resizes
  // (dropdown/options/toast growth) also emit onMoved and can overshoot an
  // edge — evaluating those docked the panel by itself on any expansion
  // touching the screen edge. Set in endDrag, consumed by evaluateSnap.
  const dragSnapRef = useRef(false);
  // While the grip is held the panel is being dragged; a snap or hover-driven
  // resize under the cursor would fight the move, so defer both until up.
  const pointerDownRef = useRef(false);
  const previewBusyRef = useRef(false);
  const previewQueuedRef = useRef(false);
  const dockHintWinRef = useRef<Promise<Window | null> | null>(null);
  // Release poller for native drags: the OS drag loop swallows pointerup on
  // Windows, so poll the physical button state (`left_button_down`) instead —
  // definitive, unlike position-stillness or hover heuristics.
  const dragPollRef = useRef<number | undefined>(undefined);
  const dragPollBusyRef = useRef(false);
  const disposedRef = useRef(false);
  // Along-edge drop point (physical px from monitor origin, center-based)
  // preserved across peek/rail resizes; undefined = centered.
  const dockAlongRef = useRef<number | undefined>(undefined);
  // Last dragged window geometry (state, so the dock hint re-renders and
  // tracks the landing spot along the edge while dragging).
  const [dockPreviewPos, setDockPreviewPos] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const hintGeomRef = useRef<{ width: number; height: number; x: number; y: number } | null>(null);

  // JS minimum for window geometry: compute the target shape once and issue
  // a single native resize. All visible motion is CSS inside the final
  // window (presence opacity/transform/filter/clip-path in lib/motion.ts) —
  // per-frame JS resizing over IPC was the jagged/laggy source. Shrinks wait
  // out the CSS exit (PANEL_EXIT_MS) so outgoing panels finish in the old
  // window instead of being squeezed into the new one; grows land instantly
  // so entrances play in the final window. Reduced motion skips the wait.
  const applyPanel = useCallback(async () => {
    const generation = ++motionRef.current;
    const win = getCurrentWindow();
    const [monitor, fromSize, fromPos] = await Promise.all([
      currentMonitor(),
      win.innerSize(),
      dockRef.current === "none" ? null : win.outerPosition(),
    ]);
    const scale = monitor?.scaleFactor ?? 1;
    const shape = shapeFor(
      collapsedRef.current,
      dockRef.current,
      optionsRef.current,
      expandedRef.current,
      peekRef.current,
      monitor ?? undefined,
      toastCountRef.current,
      dropdownOpenRef.current,
      detailOpenRef.current,
      statusOpenRef.current,
    );
    const toWidth = Math.round(shape.width * scale);
    const toHeight = Math.round(shape.height * scale);
    const toPos = monitor && fromPos && dockRef.current !== "none"
      ? dockPosition(dockRef.current, shape, monitor, dockAlongRef.current)
      : null;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shrinking =
      !reduced && (toWidth < fromSize.width || toHeight < fromSize.height);
    const delay = shrinking ? PANEL_EXIT_MS : 0;
    // Arm for every programmatic resize so its onMoved doesn't read as a drag.
    programmaticMoveRef.current = performance.now() + delay + PANEL_EXIT_MS + 80;
    if (delay > 0) await new Promise<void>((r) => window.setTimeout(r, delay));
    if (generation !== motionRef.current) return;
    await Promise.all([
      win.setSize(new PhysicalSize(toWidth, toHeight)).catch(() => {}),
      ...(toPos ? [win.setPosition(new PhysicalPosition(toPos.x, toPos.y)).catch(() => {})] : []),
    ]);
  }, []);

  // Live dock indication while dragging: scene stays untouched (resizing
  // mid-drag cancels it) — only the in-panel preview state updates, using a
  // wider threshold than the commit snap so feedback lands before contact.
  const evaluateDockPreview = useCallback(
    async (clientPoint?: { x: number; y: number }) => {
      if (disposedRef.current) return;
      if (previewBusyRef.current) {
        // Dropped evaluations left the preview (and blob morph) stale when
        // the drag stopped right at an edge with no further onMoved coming;
        // queue one re-run for when the in-flight evaluation settles.
        previewQueuedRef.current = true;
        return;
      }
      if (performance.now() < programmaticMoveRef.current) return;
      previewBusyRef.current = true;
      try {
        const win = getCurrentWindow();
        const [monitor, size, position] = await Promise.all([
          currentMonitor(),
          win.outerSize(),
          win.outerPosition(),
        ]);
        if (!monitor) return;
        setDockPreviewPos({ x: position.x, y: position.y, width: size.width, height: size.height });
        const edges = nearEdges(position, size, monitor, EDGE_SNAP * 2);
        if (clientPoint) {
          // Cursor screen-snapped: CSS offset within the moving window
          // converts back to physical screen coordinates.
          const scale = monitor.scaleFactor || 1;
          const cursor = {
            x: position.x + clientPoint.x * scale,
            y: position.y + clientPoint.y * scale,
          };
          for (const edge of pointNearEdges(cursor, monitor, EDGE_SNAP * 2)) {
            if (!edges.includes(edge)) edges.push(edge);
          }
        }
        setDockPreview((prev) => (prev.join() === edges.join() ? prev : edges));
      } finally {
        previewBusyRef.current = false;
        if (previewQueuedRef.current && !disposedRef.current) {
          previewQueuedRef.current = false;
          void evaluateDockPreview();
        }
      }
    },
    [],
  );

  // Re-read the live position at evaluation time: the debounce may have fired
  // mid-drag and bailed, leaving dock stale after the button comes up.
  const evaluateSnap = useCallback(async () => {
    // A dropdown-open grow (+DROPDOWN_EXTRA_HEIGHT) can overshoot a screen
    // edge, which nearEdges reads as touching — evaluating now would dock
    // the panel to an edge the user never dragged it to. The shrink on
    // close re-triggers evaluation at the restored size.
    if (disposedRef.current || pointerDownRef.current || dropdownOpenRef.current) return;
    const now = performance.now();
    if (now < programmaticMoveRef.current) {
      // A panel resize is mid-flight; retry just after it settles instead
      // of dropping the snap (no further move may ever come to re-trigger).
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), programmaticMoveRef.current - now + 16);
      return;
    }
    // Programmatic moves (expansions touching an edge) never dock by
    // themselves — only a user drag release (endDrag) arms this.
    if (!dragSnapRef.current) return;
    const win = getCurrentWindow();
    const [monitor, size, position] = await Promise.all([
      currentMonitor(),
      win.outerSize(),
      win.outerPosition(),
    ]);
    if (!monitor) return;
    // Mid-resize sizes (e.g. dropdown-grown window before the shrink lands)
    // don't commit either; the shrink's onMoved re-triggers this at rest.
    const expected = shapeFor(
      collapsedRef.current,
      dockRef.current,
      optionsRef.current,
      expandedRef.current,
      peekRef.current,
      monitor,
      toastCountRef.current,
      dropdownOpenRef.current,
      detailOpenRef.current,
      statusOpenRef.current,
    );
    const scale = monitor.scaleFactor || 1;
    if (
      Math.abs(size.width - Math.round(expected.width * scale)) > 8 ||
      Math.abs(size.height - Math.round(expected.height * scale)) > 8
    ) {
      return;
    }
    dragSnapRef.current = false;
    setDockPreview([]);
    setDockPreviewPos(null);
    // Commit at the preview threshold (not just flush): the preview
    // promised a dock within EDGE_SNAP*2, and applyPanel animates the
    // window the remaining gap flush to the edge.
    const edge = (nearEdges(position, size, monitor, EDGE_SNAP * 2)[0] ?? "none") as Dock;
    const vertical = edge === "left" || edge === "right";
    const along =
      edge === "none"
        ? undefined
        : Math.round(
            (vertical
              ? position.y + size.height / 2 - monitor.position.y
              : position.x + size.width / 2 - monitor.position.x),
          );
    if (edge === dockRef.current) {
      if (edge !== "none") dockAlongRef.current = along;
      // Already flush on this edge: only the remembered drop point changed.
      if (edge === "none" || nearEdges(position, size, monitor, 0).includes(edge)) return;
    } else {
      window.clearTimeout(peekTimerRef.current);
      dockRef.current = edge;
      setDock(edge);
      dockAlongRef.current = along;
      peekRef.current = false;
      setPeekOpen(false);
      expandedRef.current = false;
      setExpanded(false);
    }
    await applyPanel();
  }, [applyPanel]);

  function stopButtonPoll() {
    if (dragPollRef.current !== undefined) {
      window.clearInterval(dragPollRef.current);
      dragPollRef.current = undefined;
    }
  }

  // Single drag-end path: real pointerup, buttons=0 move, or button poll.
  const endDrag = useCallback(() => {
    stopButtonPoll();
    pointerDownRef.current = false;
    setDragging(false);
    setDockPreview([]);
    // A snap deferred past pointerup never re-runs on its own. Check again
    // here so dock can't stay pinned to an edge the window has left.
    dragSnapRef.current = true;
    window.clearTimeout(snapTimerRef.current);
    snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), 0);
  }, [evaluateSnap]);

  function startButtonPoll() {
    stopButtonPoll();
    dragPollRef.current = window.setInterval(() => {
      if (dragPollBusyRef.current || disposedRef.current || !pointerDownRef.current) return;
      dragPollBusyRef.current = true;
      invoke<boolean>("left_button_down")
        .then((down) => {
          if (!down && pointerDownRef.current) endDrag();
        })
        .catch(() => {})
        .finally(() => {
          dragPollBusyRef.current = false;
        });
    }, 60);
  }

  // Drive the fullscreen dock-hint window: neon tab outlines at the flush
  // landing positions for every previewed edge (both, in a corner), at the
  // dragged along-edge spot; hidden otherwise.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      dockHintWinRef.current ??= Window.getByLabel("dockhint").catch(() => null);
      const hintWin = await dockHintWinRef.current;
      if (!hintWin || cancelled) return;
      if (dockPreview.length === 0) {
        hintGeomRef.current = null;
        await hintWin.hide().catch(() => {});
        return;
      }
      const monitor = await currentMonitor().catch(() => null);
      if (!monitor || cancelled) return;
      const geom = {
        width: monitor.size.width,
        height: monitor.size.height,
        x: monitor.position.x,
        y: monitor.position.y,
      };
      const prevGeom = hintGeomRef.current;
      if (!prevGeom || prevGeom.width !== geom.width || prevGeom.height !== geom.height || prevGeom.x !== geom.x || prevGeom.y !== geom.y) {
        hintGeomRef.current = geom;
        await Promise.all([
          hintWin.setSize(new PhysicalSize(geom.width, geom.height)),
          hintWin.setPosition(new PhysicalPosition(geom.x, geom.y)),
        ]).catch(() => {});
        if (cancelled) return;
      }
      const preview = dockPreviewPos;
      const hints = dockPreview.slice(0, 1).map((edge, i) => {
        const shape = shapeFor(collapsedRef.current, edge, false, false, false, monitor);
        const vertical = edge === "left" || edge === "right";
        const along = preview
          ? Math.round(
              vertical
                ? preview.y + preview.height / 2 - monitor.position.y
                : preview.x + preview.width / 2 - monitor.position.x,
            )
          : undefined;
        const pos = dockPosition(edge, shape, monitor, along);
        return {
          edge,
          x: (pos.x - monitor.position.x) / monitor.size.width,
          y: (pos.y - monitor.position.y) / monitor.size.height,
          w: (shape.width * monitor.scaleFactor) / monitor.size.width,
          h: (shape.height * monitor.scaleFactor) / monitor.size.height,
          // Label rides the first hint; DockHint places it inward from the
          // landing tab so it can't be clipped by the screen edge (the
          // dragged window itself is mostly off-screen at that point).
          label: i === 0 ? dockPreviewLabel : "",
        };
      });
      await emitTo("dockhint", "dock-hint", { hints, status: panelStatus }).catch(() => {});
      if (!cancelled) await hintWin.show().catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [dockPreview, dockPreviewPos, dockPreviewLabel, panelStatus]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    disposedRef.current = false;
    getCurrentWindow()
      .onMoved(() => {
        // Deliberately no peekTimer clear here: a programmatic move inside
        // the leave-grace window would cancel the retract forever (no new
        // pointerleave fires while already outside) and stick the peek open.
        // The timer re-checks pointerDown/options when it fires.
        if (pointerDownRef.current) {
          // Mid-drag: preview only; the real snap (resize) waits for release.
          void evaluateDockPreview();
          return;
        }
        // Dragging the window is not a hover-leave; don't shrink it mid-drag.
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), 120);
      })
      .then((fn) => {
        if (disposedRef.current) fn();
        else unlisten = fn;
      });
    return () => {
      disposedRef.current = true;
      window.clearTimeout(snapTimerRef.current);
      window.clearTimeout(peekTimerRef.current);
      unlisten?.();
    };
  }, [evaluateSnap]);

  // Apply the real shape on mount (the config size can differ from FULL) and
  // again when the persisted dock arrives from the async load_settings call.
  useEffect(() => {
    dockRef.current = initialDock;
    setDock(initialDock);
    peekRef.current = false;
    setPeekOpen(false);
    expandedRef.current = false;
    setExpanded(false);
    void applyPanel();
  }, [initialDock, applyPanel]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (disposed) return;
        if (!focused) {
          // Always-on-top keeps the panel visible over the other app, but a
          // revealed docked strip must still retract to its resting tab.
          setPeek(false);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const release = () => endDrag();
    const onMove = (event: PointerEvent) => {
      if (!pointerDownRef.current) return;
      // Windows: no moves reach the webview during the native drag loop; the
      // first move with buttons=0 afterwards means the drag is over.
      if (event.buttons === 0) {
        endDrag();
        return;
      }
      void evaluateDockPreview({ x: event.clientX, y: event.clientY });
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("mouseup", release);
    window.addEventListener("blur", release);
    window.addEventListener("pointermove", onMove);
    return () => {
      stopButtonPoll();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("mouseup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
    };
  }, [endDrag]);

  function setHover(hovering: boolean) {
    hoverRef.current = hovering;
    if (!hovering) suppressPeekUntilLeaveRef.current = false;
  }

  function holdPointer() {
    pointerDownRef.current = true;
    setDragging(true);
    startButtonPoll();
  }

  function setPeek(next: boolean) {
    if (dockRef.current === "none" || pointerDownRef.current) return;
    window.clearTimeout(peekTimerRef.current);
    if (next) {
      if (peekRef.current || suppressPeekUntilLeaveRef.current) return;
      peekRef.current = true;
      setPeekOpen(true);
      void applyPanel();
      return;
    }
    if (!peekRef.current || optionsRef.current || expandedRef.current || dropdownOpenRef.current || toastCountRef.current > 0) return;
    peekTimerRef.current = window.setTimeout(() => {
      // Re-check: options may have been opened, or a drag may have started,
      // while the timer was pending.
      if (optionsRef.current || pointerDownRef.current) return;
      peekRef.current = false;
      setPeekOpen(false);
      void applyPanel();
    }, PEEK_LEAVE_MS);
  }

  // Docked: retract immediately to the resting edge tab and suppress hover
  // re-open until the pointer leaves. Floating: collapse to the pill.
  async function collapsePanel() {
    window.clearTimeout(peekTimerRef.current);
    if (dockRef.current !== "none") {
      expandedRef.current = false;
      setExpanded(false);
      suppressPeekUntilLeaveRef.current = hoverRef.current;
      peekRef.current = false;
      setPeekOpen(false);
    } else {
      collapsedRef.current = true;
      setCollapsed(true);
      peekRef.current = false;
      setPeekOpen(false);
    }
    optionsRef.current = false;
    setOptionsOpen(false);
    dropdownOpenRef.current = false;
    await applyPanel();
  }

  async function expandFromPill() {
    window.clearTimeout(peekTimerRef.current);
    collapsedRef.current = false;
    setCollapsed(false);
    peekRef.current = false;
    setPeekOpen(false);
    optionsRef.current = false;
    setOptionsOpen(false);
    dropdownOpenRef.current = false;
    expandedRef.current = false;
    setExpanded(false);
    await applyPanel();
  }

  // Grow/shrink the window around an open Select popup (see DROPDOWN_EXTRA_HEIGHT):
  // the portal popup cannot escape the native window, so without the extra
  // height it clips to the small FULL/PILL window and looks empty.
  function setDropdownOpen(open: boolean) {
    if (dropdownOpenRef.current === open) return;
    dropdownOpenRef.current = open;
    void applyPanel();
  }

  // Grow/shrink the window for the separate status-toast stack below the panel.
  function setToastCount(count: number) {
    if (toastCountRef.current === count) return;
    toastCountRef.current = count;
    void applyPanel();
  }

  // Grow/shrink the FULL window for the adaptive status drawer and its second detail line.
  const setStatusDetailOpen = useCallback(
    (open: boolean) => {
      if (detailOpenRef.current === open) return;
      detailOpenRef.current = open;
      void applyPanel();
    },
    [applyPanel],
  );

  const setStatusOpen = useCallback(
    (open: boolean) => {
      if (statusOpenRef.current === open) return;
      statusOpenRef.current = open;
      void applyPanel();
    },
    [applyPanel],
  );

  async function togglePin() {
    if (dockRef.current === "none") return;
    window.clearTimeout(peekTimerRef.current);
    const next = !expandedRef.current;
    expandedRef.current = next;
    setExpanded(next);
    if (next) {
      peekRef.current = true;
      setPeekOpen(true);
    } else if (!hoverRef.current) {
      setPeek(false);
    }
    await applyPanel();
  }

  async function toggleOptions() {
    window.clearTimeout(peekTimerRef.current);
    const opening = !optionsRef.current;
    optionsRef.current = opening;
    setOptionsOpen(opening);
    // While settings are open the full panel must stay visible, even when
    // docked or after a pointer-leave (Linux hover detection can be flaky).
    if (opening && dockRef.current !== "none") {
      peekRef.current = true;
      setPeekOpen(true);
    }
    if (!opening && dockRef.current !== "none" && !hoverRef.current) {
      setPeek(false);
    }
    await applyPanel();
  }

  async function expandFromPeek() {
    window.clearTimeout(peekTimerRef.current);
    collapsedRef.current = false;
    setCollapsed(false);
    optionsRef.current = false;
    setOptionsOpen(false);
    peekRef.current = true;
    setPeekOpen(true);
    // Clicking pins the full panel open; hovering alone only reveals the strip.
    expandedRef.current = true;
    setExpanded(true);
    await applyPanel();
  }

  async function dockForSelection() {
    if (dockRef.current !== "none") return;
    window.clearTimeout(peekTimerRef.current);
    dockRef.current = DEFAULT_DOCK;
    setDock(DEFAULT_DOCK);
    peekRef.current = false;
    setPeekOpen(false);
    expandedRef.current = false;
    setExpanded(false);
    await applyPanel();
  }

  return {
    collapsed,
    dock,
    dockPreview,
    dockPreviewLabel,
    peekOpen,
    optionsOpen,
    expanded,
    dragging,
    setDropdownOpen,
    setToastCount,
    setStatusDetailOpen,
    setStatusOpen,
    setHover,
    holdPointer,
    setPeek,
    collapsePanel,
    expandFromPill,
    toggleOptions,
    togglePin,
    expandFromPeek,
    dockForSelection,
  };
}
