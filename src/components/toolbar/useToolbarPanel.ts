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
export function useToolbarPanel() {
  const [collapsed, setCollapsed] = useState(false);
  const [dock, setDock] = useState<Dock>("none");
  const [peekOpen, setPeekOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsRef = useRef(false);
  const hoverRef = useRef(false);
  const collapsedRef = useRef(false);
  const dockRef = useRef<Dock>("none");
  const peekRef = useRef(false);
  const motionRef = useRef(0);
  const snapTimerRef = useRef<number | undefined>(undefined);
  const peekTimerRef = useRef<number | undefined>(undefined);
  // setPosition emits onMoved as well. Without this guard the snap handler can
  // re-evaluate a dock mid-animation and fight itself (Linux WMs report frame
  // extents slightly differently, which makes that loop especially unstable).
  const programmaticMoveRef = useRef(0);
  const focusedRef = useRef(true);

  const applyPanel = useCallback(async () => {
    const generation = ++motionRef.current;
    const win = getCurrentWindow();
    if (dockRef.current !== "none") {
      programmaticMoveRef.current = performance.now() + MOTION_MS + 80;
    }
    const monitor = await currentMonitor();
    const scale = monitor?.scaleFactor ?? 1;
    const shape = shapeFor(collapsedRef.current, dockRef.current, peekRef.current, optionsRef.current);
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

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onMoved(({ payload }) => {
        if (performance.now() < programmaticMoveRef.current) return;
        // Dragging the window is not a hover-leave; don't shrink it mid-drag.
        window.clearTimeout(peekTimerRef.current);
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = window.setTimeout(async () => {
          if (disposed) return;
          const win = getCurrentWindow();
          const [monitor, size] = await Promise.all([currentMonitor(), win.outerSize()]);
          if (!monitor) return;
          const edge = touchedEdge(payload, size, monitor);
          if (edge === dockRef.current) return;
          window.clearTimeout(peekTimerRef.current);
          dockRef.current = edge;
          setDock(edge);
          peekRef.current = false;
          setPeekOpen(false);
          await applyPanel();
        }, 120);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      window.clearTimeout(snapTimerRef.current);
      window.clearTimeout(peekTimerRef.current);
      unlisten?.();
    };
  }, [applyPanel]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (disposed) return;
        focusedRef.current = focused;
        if (!focused) {
          // Clicking another app must not shrink the panel. The Rust side
          // re-asserts always-on-top so it stays visible; cancelling the
          // hover-leave timer keeps the current shape on screen too.
          window.clearTimeout(peekTimerRef.current);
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

  function setHover(hovering: boolean) {
    hoverRef.current = hovering;
  }

  function setPeek(next: boolean) {
    if (dockRef.current === "none") return;
    window.clearTimeout(peekTimerRef.current);
    if (next) {
      if (peekRef.current) return;
      peekRef.current = true;
      setPeekOpen(true);
      void applyPanel();
      return;
    }
    // A focus loss is not a real "leave": the user is interacting with another
    // app, and the panel must stay visible instead of collapsing away.
    if (!focusedRef.current || !peekRef.current || optionsRef.current) return;
    peekTimerRef.current = window.setTimeout(() => {
      // Re-check: options may have been opened while the timer was pending.
      if (optionsRef.current) return;
      peekRef.current = false;
      setPeekOpen(false);
      void applyPanel();
    }, PEEK_LEAVE_MS);
  }

  async function toggleCollapse() {
    window.clearTimeout(peekTimerRef.current);
    collapsedRef.current = !collapsedRef.current;
    setCollapsed(collapsedRef.current);
    peekRef.current = false;
    setPeekOpen(false);
    optionsRef.current = false;
    setOptionsOpen(false);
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
    await applyPanel();
  }

  async function dockForSelection() {
    if (dockRef.current !== "none") return;
    window.clearTimeout(peekTimerRef.current);
    dockRef.current = DEFAULT_DOCK;
    setDock(DEFAULT_DOCK);
    peekRef.current = false;
    setPeekOpen(false);
    await applyPanel();
  }

  return {
    collapsed,
    dock,
    peekOpen,
    optionsOpen,
    setHover,
    setPeek,
    toggleCollapse,
    toggleOptions,
    expandFromPeek,
    dockForSelection,
  };
}
