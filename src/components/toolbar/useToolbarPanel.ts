import { useCallback, useEffect, useRef, useState } from "react";
import { currentMonitor, getCurrentWindow, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import {
  DEFAULT_DOCK,
  dockPosition,
  easeOut,
  MOTION_MS,
  PEEK_LEAVE_MS,
  shapeFor,
  touchedEdge,
  type Dock,
} from "../../lib/geometry";

/**
 * Window shape, edge snapping and hover peek for the floating toolbar.
 * All animation state lives in refs so the render state can stay minimal.
 */
export function useToolbarPanel(initialDock: Dock = "none") {
  const [collapsed, setCollapsed] = useState(false);
  const [dock, setDock] = useState<Dock>(initialDock);
  const [peekOpen, setPeekOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const optionsRef = useRef(false);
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
  const pointerHoldTimerRef = useRef<number | undefined>(undefined);
  const disposedRef = useRef(false);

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
    );
    const fromSize = await win.innerSize();
    const fromPos = dockRef.current === "none" ? null : await win.outerPosition();
    const toWidth = Math.round(shape.width * scale);
    const toHeight = Math.round(shape.height * scale);
    const toPos = monitor && fromPos && dockRef.current !== "none"
      ? dockPosition(dockRef.current, shape, monitor)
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

  // Re-read the live position at evaluation time: the debounce may have fired
  // mid-drag and bailed, leaving dock stale after the button comes up.
  const evaluateSnap = useCallback(async () => {
    if (disposedRef.current || pointerDownRef.current) return;
    if (performance.now() < programmaticMoveRef.current) return;
    const win = getCurrentWindow();
    const [monitor, size, position] = await Promise.all([
      currentMonitor(),
      win.outerSize(),
      win.outerPosition(),
    ]);
    if (!monitor) return;
    const edge = touchedEdge(position, size, monitor);
    if (edge === dockRef.current) return;
    window.clearTimeout(peekTimerRef.current);
    dockRef.current = edge;
    setDock(edge);
    peekRef.current = false;
    setPeekOpen(false);
    expandedRef.current = false;
    setExpanded(false);
    await applyPanel();
  }, [applyPanel]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    disposedRef.current = false;
    getCurrentWindow()
      .onMoved(() => {
        // Dragging the window is not a hover-leave; don't shrink it mid-drag.
        window.clearTimeout(peekTimerRef.current);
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
      // A snap deferred past pointerup never re-runs on its own. Check again
      // here so dock can't stay pinned to an edge the window has left.
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => void evaluateSnap(), 0);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("mouseup", release);
    window.addEventListener("blur", release);
    return () => {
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
    window.clearTimeout(pointerHoldTimerRef.current);
    // If the OS eats the release after a native drag, don't suppress snapping forever.
    pointerHoldTimerRef.current = window.setTimeout(() => {
      pointerDownRef.current = false;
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
    if (!peekRef.current || optionsRef.current || expandedRef.current) return;
    peekTimerRef.current = window.setTimeout(() => {
      // Re-check: options may have been opened while the timer was pending.
      if (optionsRef.current) return;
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
    expandedRef.current = false;
    setExpanded(false);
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
    peekOpen,
    optionsOpen,
    expanded,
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
