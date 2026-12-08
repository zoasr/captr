import { useCallback, useEffect, useRef, useState } from "react";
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
  easeOut,
  EDGE_SNAP,
  MOTION_MS,
  nearEdges,
  PEEK_LEAVE_MS,
  pointNearEdges,
  shapeFor,
  type Dock,
} from "../../lib/geometry";

/**
 * Window shape, edge snapping and hover peek for the floating toolbar.
 * All animation state lives in refs so the render state can stay minimal.
 */
export function useToolbarPanel(initialDock: Dock = "none") {
  const [collapsed, setCollapsed] = useState(false);
  const [dock, setDock] = useState<Dock>(initialDock);
  /** Edges the dragged panel is touching right now; empty when not near any. */
  const [dockPreview, setDockPreview] = useState<Exclude<Dock, "none">[]>([]);
  const [peekOpen, setPeekOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  /** Grip-drag in progress: panels visually collapse to a blob at the cursor. */
  const [dragging, setDragging] = useState(false);
  const expandedRef = useRef(false);
  const optionsRef = useRef(false);
  const dropdownOpenRef = useRef(false);
  const toastCountRef = useRef(0);
  const hoverRef = useRef(false);
  const collapsedRef = useRef(false);
  const dockRef = useRef<Dock>(initialDock);
  const peekRef = useRef(false);
  const motionRef = useRef(0);
  const snapTimerRef = useRef<number | undefined>(undefined);
  const peekTimerRef = useRef<number | undefined>(undefined);
  // setSize and setPosition both emit onMoved. Without this guard the snap
  // handler re-evaluates a dock mid-animation and fights itself.
  const programmaticMoveRef = useRef(0);
  // A native Tauri drag owns the window while the mouse is held. A snap or
  // hover-driven resize in that window cancels the drag, so defer both until up.
  const pointerDownRef = useRef(false);
  const previewBusyRef = useRef(false);
  const dockHintWinRef = useRef<Promise<Window | null> | null>(null);
  // Position poller for held drags: onMoved/pointerup delivery during the
  // native OS drag loop is unreliable, so poll instead and detect drag-end
  // by position stability.
  const dragPollRef = useRef<number | undefined>(undefined);
  const dragLastKeyRef = useRef("");
  const dragMovedRef = useRef(false);
  const dragStableRef = useRef(0);
  const dragBusyRef = useRef(false);
  const pointerHoldTimerRef = useRef<number | undefined>(undefined);
  const disposedRef = useRef(false);
  // Along-edge drop point (physical px from monitor origin, center-based)
  // preserved across peek/rail resizes; undefined = centered.
  const dockAlongRef = useRef<number | undefined>(undefined);
  // Last dragged window geometry (state, so the dock hint re-renders and
  // tracks the landing spot along the edge while dragging).
  const [dockPreviewPos, setDockPreviewPos] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const hintGeomRef = useRef<{ width: number; height: number; x: number; y: number } | null>(null);

  const applyPanel = useCallback(async () => {
    const generation = ++motionRef.current;
    const win = getCurrentWindow();
    // Arm this for every programmatic resize, not just docked ones — a floating
    // panel opening options resizes too, and that onMoved must not read as a drag.
    programmaticMoveRef.current = performance.now() + MOTION_MS + 80;
    const monitor = await currentMonitor();
    const scale = monitor?.scaleFactor ?? 1;
    const shape = shapeFor(
      collapsedRef.current,
      dockRef.current,
      optionsRef.current,
      expandedRef.current,
      peekRef.current,
      monitor ?? undefined,
      dropdownOpenRef.current,
      toastCountRef.current,
    );
    const fromSize = await win.innerSize();
    const fromPos = dockRef.current === "none" ? null : await win.outerPosition();
    const toWidth = Math.round(shape.width * scale);
    const toHeight = Math.round(shape.height * scale);
    const toPos = monitor && fromPos && dockRef.current !== "none"
      ? dockPosition(dockRef.current, shape, monitor, dockAlongRef.current)
      : null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void win.setSize(new PhysicalSize(toWidth, toHeight));
      if (toPos) void win.setPosition(new PhysicalPosition(toPos.x, toPos.y));
      return;
    }
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const frame = async (now: number) => {
        if (generation !== motionRef.current) {
          resolve();
          return;
        }
        const progress = Math.min(1, (now - started) / MOTION_MS);
        const eased = easeOut(progress);
        const ops = [
          win.setSize(
            new PhysicalSize(
              Math.round(fromSize.width + (toWidth - fromSize.width) * eased),
              Math.round(fromSize.height + (toHeight - fromSize.height) * eased),
            ),
          ),
        ];
        if (toPos && fromPos) {
          ops.push(
            win.setPosition(
              new PhysicalPosition(
                Math.round(fromPos.x + (toPos.x - fromPos.x) * eased),
                Math.round(fromPos.y + (toPos.y - fromPos.y) * eased),
              ),
            ),
          );
        }
        await Promise.all(ops);
        if (generation !== motionRef.current) {
          resolve();
          return;
        }
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }, []);

  // Live dock indication while dragging: scene stays untouched (resizing
  // mid-drag cancels it) — only the in-panel preview state updates, using a
  // wider threshold than the commit snap so feedback lands before contact.
  const evaluateDockPreview = useCallback(
    async (clientPoint?: { x: number; y: number }) => {
      if (previewBusyRef.current || disposedRef.current) return;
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
      }
    },
    [],
  );

  // Re-read the live position at evaluation time: the debounce may have fired
  // mid-drag and bailed, leaving dock stale after the button comes up.
  const evaluateSnap = useCallback(async () => {
    if (disposedRef.current || pointerDownRef.current) return;
    const now = performance.now();
    if (now < programmaticMoveRef.current) {
      // A panel resize is mid-flight; retry just after it settles instead
      // of dropping the snap (no further move may ever come to re-trigger).
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), programmaticMoveRef.current - now + 16);
      return;
    }
    setDockPreview([]);
    stopDragPoll();
    const win = getCurrentWindow();
    const [monitor, size, position] = await Promise.all([
      currentMonitor(),
      win.outerSize(),
      win.outerPosition(),
    ]);
    if (!monitor) return;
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

  function stopDragPoll() {
    if (dragPollRef.current !== undefined) {
      window.clearInterval(dragPollRef.current);
      dragPollRef.current = undefined;
    }
  }

  async function pollDragPosition() {
    if (dragBusyRef.current || disposedRef.current) return;
    if (!pointerDownRef.current) {
      stopDragPoll();
      return;
    }
    dragBusyRef.current = true;
    try {
      const win = getCurrentWindow();
      const [monitor, size, position] = await Promise.all([
        currentMonitor(),
        win.outerSize(),
        win.outerPosition(),
      ]);
      if (!monitor) return;
      const key = `${position.x},${position.y},${size.width},${size.height}`;
      if (key !== dragLastKeyRef.current) {
        dragLastKeyRef.current = key;
        dragMovedRef.current = true;
        dragStableRef.current = 0;
        setDockPreviewPos({ x: position.x, y: position.y, width: size.width, height: size.height });
        const edges = nearEdges(position, size, monitor, EDGE_SNAP * 2);
        setDockPreview((prev) => (prev.join() === edges.join() ? prev : edges));
      } else if (dragMovedRef.current) {
        dragStableRef.current += 1;
        if (dragStableRef.current >= 5 && !hoverRef.current) {
          // ~400ms still AND the pointer already left the window: the
          // release was eaten by the native drag loop. (Stillness alone
          // is just a pause-hold mid-drag — ending then pops the blob
          // back and resizes under the user's cursor.)
          stopDragPoll();
          pointerDownRef.current = false;
          setDragging(false);
          setDockPreview([]);
          void evaluateSnap();
        }
      }
    } finally {
      dragBusyRef.current = false;
    }
  }

  function startDragPoll() {
    if (dragPollRef.current !== undefined) return;
    dragLastKeyRef.current = "";
    dragMovedRef.current = false;
    dragStableRef.current = 0;
    void pollDragPosition();
    dragPollRef.current = window.setInterval(() => void pollDragPosition(), 80);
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
      const hints = dockPreview.map((edge) => {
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
        };
      });
      await emitTo("dockhint", "dock-hint", hints).catch(() => {});
      if (!cancelled) await hintWin.show().catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [dockPreview, dockPreviewPos]);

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
    const release = () => {
      window.clearTimeout(pointerHoldTimerRef.current);
      pointerDownRef.current = false;
      setDragging(false);
      stopDragPoll();
      setDockPreview([]);
      // A snap deferred past pointerup never re-runs on its own. Check again
      // here so dock can't stay pinned to an edge the window has left.
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), 0);
    };
    const onMove = (event: PointerEvent) => {
      if (pointerDownRef.current) void evaluateDockPreview({ x: event.clientX, y: event.clientY });
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("mouseup", release);
    window.addEventListener("blur", release);
    window.addEventListener("pointermove", onMove);
    return () => {
      stopDragPoll();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("mouseup", release);
      window.removeEventListener("blur", release);
      window.clearTimeout(pointerHoldTimerRef.current);
    };
  }, [evaluateSnap]);

  function setHover(hovering: boolean) {
    hoverRef.current = hovering;
  }

  function holdPointer() {
    pointerDownRef.current = true;
    setDragging(true);
    startDragPoll();
    window.clearTimeout(pointerHoldTimerRef.current);
    // If the OS eats the release after a native drag, don't suppress snapping forever.
    pointerHoldTimerRef.current = window.setTimeout(() => {
      pointerDownRef.current = false;
      setDragging(false);
      setDockPreview([]);
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), 0);
    }, 5000);
  }

  function setPeek(next: boolean) {
    if (dockRef.current === "none" || pointerDownRef.current) return;
    window.clearTimeout(peekTimerRef.current);
    if (next) {
      if (peekRef.current) return;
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

  // Docked: leave the pinned card and return to the resting tab, without
  // touching the floating pill preference. Floating: collapse to the pill.
  async function collapsePanel() {
    window.clearTimeout(peekTimerRef.current);
    if (dockRef.current !== "none") {
      expandedRef.current = false;
      setExpanded(false);
      // Keep the tab revealed while the pointer is still over the window;
      // otherwise it disappears until the pointer leaves and returns.
      peekRef.current = hoverRef.current;
      setPeekOpen(peekRef.current);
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

  // Grow/shrink the window around an open Select popup (see DROPDOWN_EXTRA_HEIGHT).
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
    peekOpen,
    optionsOpen,
    expanded,
    dragging,
    setDropdownOpen,
    setToastCount,
    setHover,
    holdPointer,
    setPeek,
    collapsePanel,
    expandFromPill,
    toggleOptions,
    expandFromPeek,
    dockForSelection,
  };
}
